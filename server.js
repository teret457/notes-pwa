const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const webpush = require('web-push');
const bodyParser = require('body-parser');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(bodyParser.json());

// === ВАШИ VAPID КЛЮЧИ ===
const vapidKeys = {
  publicKey: 'BBfaaoYHkSt3kfMDZ79R1HqmMFPqwLKPVdBwrBnhAKb-mC0tI__QVc4Wl-qusjMcy_VgXdaNV1odXgQcZw_ZC7Y',
  privateKey: '_tAXyuDhX3Gc15M79IM-UbJFDi4OYNdqLTIkCCSQ_zI'
};

webpush.setVapidDetails('mailto:test@example.com', vapidKeys.publicKey, vapidKeys.privateKey);

const server = http.createServer(app);
const io = socketIo(server, { 
  cors: { origin: '*', methods: ['GET', 'POST'] } 
});

let subscriptions = [];
const reminders = new Map();

io.on('connection', socket => {
  console.log('✅ Клиент подключён:', socket.id);
  
  socket.on('newTask', task => {
    console.log('📝 Получена новая задача:', task);
    io.emit('taskAdded', task);
    
    const payload = JSON.stringify({ title: 'Новая задача', body: task.text });
    subscriptions.forEach(sub => {
      webpush.sendNotification(sub, payload).catch(err => console.error('Push error:', err));
    });
  });

  socket.on('newReminder', reminder => {
    console.log('🔔 ПОЛУЧЕНО НОВОЕ НАПОМИНАНИЕ:', reminder);
    const { id, text, reminderTime } = reminder;
    const delay = reminderTime - Date.now();
    
    console.log(`⏱ Задержка: ${Math.round(delay / 1000 / 60)} мин. (ID: ${id})`);
    
    if (delay <= 0) {
      console.log('❌ Время уже прошло, напоминание не установлено');
      return;
    }
    
    const timeoutId = setTimeout(() => {
      console.log('⏰ ВРЕМЯ НАПОМИНАНИЯ НАСТАЛО! Отправка push:', text);
      const payload = JSON.stringify({ title: '⏰ Напоминание', body: text, reminderId: id });
      
      subscriptions.forEach(sub => {
        webpush.sendNotification(sub, payload)
          .then(() => console.log('✅ Push успешно отправлен'))
          .catch(err => console.error('❌ Ошибка отправки push:', err.message));
      });
      reminders.delete(id);
    }, delay);
    
    reminders.set(id, { timeoutId, text, reminderTime });
    console.log(`💾 Напоминание сохранено. Активных напоминаний: ${reminders.size}`);
  });

  socket.on('disconnect', () => console.log('❌ Клиент отключён:', socket.id));
});

app.post('/subscribe', (req, res) => {
  console.log('➕ Новая подписка:', req.body.endpoint);
  subscriptions.push(req.body);
  res.status(201).json({ msg: 'OK' });
});

app.post('/unsubscribe', (req, res) => {
  const { endpoint } = req.body;
  subscriptions = subscriptions.filter(s => s.endpoint !== endpoint);
  res.status(200).json({ msg: 'OK' });
});

app.post('/snooze', (req, res) => {
  const id = parseInt(req.query.reminderId, 10);
  if (!id || !reminders.has(id)) return res.status(404).json({ error: 'Not found' });
  
  const rem = reminders.get(id);
  clearTimeout(rem.timeoutId);
  
  const newDelay = 5 * 60 * 1000;
  const newTid = setTimeout(() => {
    const payload = JSON.stringify({ title: '⏰ Отложено', body: rem.text, reminderId: id });
    subscriptions.forEach(sub => webpush.sendNotification(sub, payload).catch(console.error));
    reminders.delete(id);
  }, newDelay);
  
  reminders.set(id, { timeoutId: newTid, text: rem.text, reminderTime: Date.now() + newDelay });
  console.log(`🔄 Напоминание ${id} отложено на 5 минут`);
  res.json({ msg: 'Snoozed 5min' });
});

server.listen(3001, () => {
  console.log('🚀 Backend запущен: http://localhost:3001');
});