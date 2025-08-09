// firebase.js
const admin = require('firebase-admin');
const serviceAccount = require('./firebaseKey.json'); // <-- Aquí va tu archivo

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  databaseURL: 'https://qrsjmaquinsa-default-rtdb.firebaseio.com/'
});

const db = admin.database();

module.exports = db;
