// test.js
const db = require('./firebase');

const ref = db.ref('test/conexion');

ref.set({ mensaje: "Hola Abigail, Firebase conectado 🎉" })
  .then(() => {
    console.log('✅ Datos enviados correctamente a Firebase');
  })
  .catch((error) => {
    console.error('❌ Error al enviar datos:', error);
  });
