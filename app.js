const contentDiv = document.getElementById('app-content');
const homeBtn = document.getElementById('home-btn');
const aboutBtn = document.getElementById('about-btn');
const enableBtn = document.getElementById('enable-push');
const disableBtn = document.getElementById('disable-push');
const socket = io('http://localhost:3001');

function setActiveButton(activeId) {
  [homeBtn, aboutBtn].forEach(btn => btn.classList.remove('active'));
  document.getElementById(activeId).classList.add('active');
}

async function loadContent(page) {
  try {
    const response = await fetch(`/content/${page}.html`);
    contentDiv.innerHTML = await response.text();
    if (page === 'home') initNotes();
  } catch (err) {
    contentDiv.innerHTML = `<p style="text-align:center; color:#ef4444;">Ошибка загрузки.</p>`;
  }
}

homeBtn.addEventListener('click', () => { setActiveButton('home-btn'); loadContent('home'); });
aboutBtn.addEventListener('click', () => { setActiveButton('about-btn'); loadContent('about'); });
loadContent('home');

function initNotes() {
  const form = document.getElementById('note-form');
  const input = document.getElementById('note-input');
  const reminderForm = document.getElementById('reminder-form');
  const reminderText = document.getElementById('reminder-text');
  const reminderTime = document.getElementById('reminder-time');
  const list = document.getElementById('notes-list');
  const noNotes = document.getElementById('no-notes');

  function loadNotes() {
    const notes = JSON.parse(localStorage.getItem('notes') || '[]');
    if (notes.length === 0) {
      list.innerHTML = '';
      if (noNotes) noNotes.style.display = 'block';
      return;
    }
    if (noNotes) noNotes.style.display = 'none';
    
    list.innerHTML = notes.map(note => {
      const hasReminder = note.reminder ? 'has-reminder' : '';
      const reminderInfo = note.reminder ? `<span class="reminder-info">⏰ Напоминание: ${new Date(note.reminder).toLocaleString('ru-RU')}</span>` : '';
      return `<div class="card ${hasReminder}" data-id="${note.id}" onclick="openNoteModal(${note.id})">
        <strong>${note.text}</strong>${reminderInfo}
      </div>`;
    }).join('');
  }

  function addNote(text, reminderTimestamp = null) {
    const notes = JSON.parse(localStorage.getItem('notes') || '[]');
    const newNote = { id: Date.now(), text, reminder: reminderTimestamp };
    notes.push(newNote);
    localStorage.setItem('notes', JSON.stringify(notes));
    loadNotes();

    if (reminderTimestamp) {
      console.log('🔔 ОТПРАВКА НАПОМИНАНИЯ НА СЕРВЕР:', { id: newNote.id, text, reminderTime: reminderTimestamp });
      socket.emit('newReminder', { id: newNote.id, text, reminderTime: reminderTimestamp });
    } else {
      console.log('📝 Отправка обычной задачи');
      socket.emit('newTask', { text, timestamp: Date.now() });
    }
  }

  if (form) {
    form.onsubmit = e => { e.preventDefault(); const t = input.value.trim(); if(t){ addNote(t); input.value=''; } };
  }
  
  if (reminderForm) {
    reminderForm.onsubmit = e => {
      e.preventDefault();
      const t = reminderText.value.trim(), dt = reminderTime.value;
      if (t && dt) {
        const ts = new Date(dt).getTime();
        if (ts > Date.now()) { 
          console.log('✅ Время в будущем, создаём напоминание');
          addNote(t, ts); 
          reminderText.value = ''; 
          reminderTime.value = ''; 
        } else {
          alert('Дата должна быть в будущем');
        }
      }
    };
  }
  loadNotes();
}

function openNoteModal(noteId) {
  const notes = JSON.parse(localStorage.getItem('notes') || '[]');
  const note = notes.find(n => n.id === noteId);
  if (!note) return;

  document.getElementById('modal-title').textContent = '📝 Заметка';
  document.getElementById('modal-text').textContent = note.text;
  const reminderBlock = document.getElementById('modal-reminder');
  if (note.reminder) {
    document.getElementById('modal-reminder-time').textContent = new Date(note.reminder).toLocaleString('ru-RU');
    reminderBlock.style.display = 'block';
  } else {
    reminderBlock.style.display = 'none';
  }
  document.getElementById('note-modal').classList.add('active');
}

function closeModal() { document.getElementById('note-modal').classList.remove('active'); }
document.getElementById('note-modal')?.addEventListener('click', e => { if (e.target.id === 'note-modal') closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

socket.on('taskAdded', task => {
  const toast = document.createElement('div');
  toast.textContent = `📩 Новая задача: ${task.text}`;
  toast.style.cssText = `position:fixed;top:10px;right:10px;background:linear-gradient(135deg,#0ea5e9,#3b82f6);color:#fff;padding:1rem;border-radius:8px;z-index:9999;`;
  document.body.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; setTimeout(() => toast.remove(), 300); }, 3000);
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      console.log('SW registered:', reg.scope);
      
      async function updateUI() {
        const sub = await reg.pushManager.getSubscription();
        if (enableBtn && disableBtn) {
          enableBtn.style.display = sub ? 'none' : 'inline-block';
          disableBtn.style.display = sub ? 'inline-block' : 'none';
        }
      }
      updateUI();

      if (enableBtn) {
        enableBtn.onclick = async () => {
          if (Notification.permission === 'denied') return alert('Разрешите уведомления в браузере');
          if (Notification.permission === 'default') {
            const p = await Notification.requestPermission();
            if (p !== 'granted') return alert('Нужно разрешение');
          }
          await subscribeToPush(reg); updateUI();
        };
      }
      if (disableBtn) {
        disableBtn.onclick = async () => { await unsubscribeFromPush(reg); updateUI(); };
      }
    } catch(e) { console.error('SW fail:', e); }
  });
}

function urlBase64ToUint8Array(s) {
  const p = '='.repeat((4 - s.length % 4) % 4);
  const b64 = (s + p).replace(/-/g,'+').replace(/_/g,'/');
  const raw = window.atob(b64);
  const out = new Uint8Array(raw.length);
  for(let i=0; i<raw.length; ++i) out[i] = raw.charCodeAt(i);
  return out;
}

async function subscribeToPush(reg) {
  try {
    // === ВАШ PUBLIC KEY ===
    const VAPID_PUBLIC = 'BBfaaoYHkSt3kfMDZ79R1HqmMFPqwLKPVdBwrBnhAKb-mC0tI__QVc4Wl-qusjMcy_VgXdaNV1odXgQcZw_ZC7Y';
    const subscription = await reg.pushManager.subscribe({ 
      userVisibleOnly: true, 
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC) 
    });
    await fetch('http://localhost:3001/subscribe', { 
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(subscription) 
    });
    console.log('✅ Подписка отправлена на сервер');
  } catch (err) { console.error('Ошибка подписки:', err); }
}

async function unsubscribeFromPush(reg) {
  const sub = await reg.pushManager.getSubscription();
  if (sub) {
    await fetch('http://localhost:3001/unsubscribe', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({endpoint: sub.endpoint}) });
    await sub.unsubscribe();
  }
}