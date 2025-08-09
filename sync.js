const { MongoClient } = require('mongodb');
const db = require('./firebase');

const mongoUri = 'mongodb://localhost:27017/';
const dbName = 'QRSJMAQUINSA';
const collectionName = 'ubicaciones';

// Función para limpiar claves inválidas para Firebase Realtime Database
function sanitizeKeys(obj) {
  if (typeof obj !== 'object' || obj === null) return obj;

  if (Array.isArray(obj)) {
    return obj.map(sanitizeKeys);
  }

  const sanitizedObj = {};
  for (const key in obj) {
    // Reemplaza caracteres inválidos por guion bajo
    const safeKey = key.replace(/[.#$/\[\]"]/g, '_');
    sanitizedObj[safeKey] = sanitizeKeys(obj[key]);
  }
  return sanitizedObj;
}

async function syncMongoToFirebase() {
  const client = new MongoClient(mongoUri, { useUnifiedTopology: true });

  try {
    await client.connect();
    console.log('✅ Conectado a MongoDB');

    const database = client.db(dbName);
    const collection = database.collection(collectionName);

    const data = await collection.find({}).toArray();

    // Limpia las claves del objeto antes de subir
    const safeData = data.map(item => sanitizeKeys(item));

    const ref = db.ref(`mongoSync/${collectionName}`);
    await ref.set(safeData);

    console.log(`✅ ${safeData.length} documentos sincronizados a Firebase`);
  } catch (error) {
    console.error('❌ Error durante la sincronización:', error);
  } finally {
    await client.close();
  }
}

syncMongoToFirebase();
