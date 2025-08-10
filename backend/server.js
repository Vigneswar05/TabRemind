require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const webpush = require('web-push');
const cors = require('cors');
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(bodyParser.json());

const DATA_FILE = path.join(__dirname, 'data.json');

// Load reminders from JSON file
function loadData() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Error loading data:', err);
    return [];
  }
}

// Save reminders to JSON file
function saveData(data) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
    console.log('Data saved successfully');
  } catch (err) {
    console.error('Error saving data:', err);
  }
}

// Load reminders initially
let userReminders = loadData();
console.log('Initial userReminders loaded:', userReminders);

const vapidPublicKey = process.env.VAPID_PUBLIC_KEY;
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;

if (!vapidPublicKey || !vapidPrivateKey) {
  console.error('Error: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be set in environment variables.');
  process.exit(1);
}

webpush.setVapidDetails(
  'mailto:you@example.com', // Change your email here
  vapidPublicKey,
  vapidPrivateKey
);

// Subscribe route
app.post('/subscribe', (req, res) => {
  const { name, subscription } = req.body;
  if (!name || !subscription) {
    return res.status(400).json({ error: 'Missing name or subscription' });
  }

  const idx = userReminders.findIndex(r => r.name === name);
  if (idx !== -1) {
    userReminders[idx].subscription = subscription;
    console.log(`Updated subscription for ${name}`);
  } else {
    userReminders.push({ name, times: [], subscription });
    console.log(`Added new subscription for ${name}`);
  }

  saveData(userReminders);
  res.status(201).json({ message: 'Subscribed successfully' });
});

// Save reminders route
app.post('/reminders', (req, res) => {
  const { name, times } = req.body;

  if (!name || !times || !Array.isArray(times)) {
    return res.status(400).json({ error: 'Invalid data' });
  }

  const idx = userReminders.findIndex(r => r.name === name);
  if (idx !== -1) {
    userReminders[idx].times = times;
    console.log(`Updated reminder times for ${name}: ${times.join(', ')}`);
  } else {
    userReminders.push({ name, times, subscription: null });
    console.log(`Added reminder for ${name}: ${times.join(', ')}`);
  }

  saveData(userReminders);
  res.status(201).json({ message: 'Reminder saved' });
});

// Root route
app.get('/', (req, res) => {
  res.send('Tablet Reminder Backend Running');
});

// Return VAPID public key
app.get('/vapidPublicKey', (req, res) => {
  res.json({ publicKey: vapidPublicKey });
});

// Test notification route - send notification immediately to a user by name
app.post('/test-notification', (req, res) => {
  const { name } = req.body;
  const user = userReminders.find(u => u.name === name);
  if (!user || !user.subscription) {
    return res.status(404).json({ error: 'User or subscription not found' });
  }
  sendNotificationToSubscription(
    user.subscription,
    'Test Notification',
    'This is a test notification!'
  );
  res.json({ message: 'Test notification sent' });
});

// Notification sender with detailed logging
function sendNotificationToSubscription(subscription, title, message) {
  console.log('Sending notification with subscription:', subscription);
  webpush.sendNotification(subscription, JSON.stringify({ title, message }))
    .then(() => console.log('Notification sent successfully'))
    .catch(err => {
      console.error('Notification error:', err);

      // Remove subscription if it is no longer valid (e.g., 410 Gone)
      if (err.statusCode === 410 || err.statusCode === 404) {
        console.log('Subscription no longer valid, removing it.');
        userReminders = userReminders.filter(u => u.subscription !== subscription);
        saveData(userReminders);
      }
    });
}

// Cron job every minute to send notifications at user-set times
cron.schedule('* * * * *', () => {
  const now = new Date();

  const utcHours = now.getUTCHours().toString().padStart(2, '0');
  const utcMinutes = now.getUTCMinutes().toString().padStart(2, '0');
  const currentTime = `${utcHours}:${utcMinutes}`;

  console.log(`Cron job running at UTC time ${currentTime}`);

  userReminders.forEach(user => {
    if (user.subscription && user.times.includes(currentTime)) {
      console.log(`Sending notification to ${user.name} at ${currentTime}`);
      sendNotificationToSubscription(
        user.subscription,
        'Tablet Reminder',
        `Time to take your tablet: ${user.name}`
      );
    }
  });
});


const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Backend running on port ${PORT}`));
