require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { MongoClient } = require('mongodb');
const admin = require('firebase-admin');

// Cargar configuración de Firebase
let serviceAccount;
try {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    // En producción (Railway)
    serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    console.log('✅ Firebase config cargada desde variable de entorno');
  } else {
    // En desarrollo local
    serviceAccount = require('./firebaseKey.json');
    console.log('✅ Firebase config cargada desde archivo local');
  }
} catch (error) {
  console.error('❌ Error: No se encontró configuración de Firebase');
  console.error('💡 Asegúrate de tener FIREBASE_SERVICE_ACCOUNT en Railway o firebaseKey.json localmente');
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 3000;

// Middlewares
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Middleware de logging
app.use((req, res, next) => {
  const timestamp = new Date().toISOString();
  console.log(`${timestamp} - ${req.method} ${req.path}`);
  if (req.method === 'POST' || req.method === 'PUT') {
    console.log('📦 Body:', JSON.stringify(req.body, null, 2));
  }
  next();
});

// Firebase admin init
try {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    databaseURL: 'https://qrsjmaquinsa-default-rtdb.firebaseio.com/'
  });
  console.log('✅ Firebase Admin inicializado correctamente');
} catch (error) {
  console.error('❌ Error inicializando Firebase:', error.message);
}

const firebaseDb = admin.database();

// MongoDB config
const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/';
const dbName = 'QRSJMAQUINSA';
const collectionName = 'ubicaciones';

// Variable para mantener la conexión de MongoDB
let mongoClient = null;
let mongoDB = null;

// Función para conectar a MongoDB (OPCIONAL - solo respaldo)
async function connectToMongoDB() {
  // Si no hay MongoDB configurado o es localhost, no intentar conectar en producción
  if (!mongoUri || 
      mongoUri === 'mongodb://localhost:27017/' || 
      process.env.NODE_ENV === 'production' && mongoUri.includes('localhost')) {
    console.log('⚠️ MongoDB no configurado o en localhost - usando solo Firebase');
    return null;
  }

  if (mongoClient && mongoDB) {
    return mongoDB;
  }
  
  try {
    mongoClient = new MongoClient(mongoUri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });
    
    await mongoClient.connect();
    mongoDB = mongoClient.db(dbName);
    
    await mongoDB.admin().ping();
    console.log('✅ Conectado a MongoDB correctamente');
    
    return mongoDB;
  } catch (error) {
    console.error('❌ Error conectando a MongoDB:', error.message);
    console.log('📡 Continuando solo con Firebase...');
    return null;
  }
}

// Función para limpiar claves no válidas para Firebase
function sanitizeKeys(obj) {
  if (typeof obj !== 'object' || obj === null) return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeKeys);
  
  const sanitizedObj = {};
  for (const key in obj) {
    const safeKey = key.replace(/[.#$/\[\]"]/g, '_').replace(/\s+/g, '_');
    sanitizedObj[safeKey] = sanitizeKeys(obj[key]);
  }
  return sanitizedObj;
}

// 🔥 Función para obtener el siguiente número DIRECTAMENTE de Firebase mongoSync/ubicaciones
async function getNextAvailableNumber() {
  try {
    console.log('🔍 Consultando Firebase mongoSync/ubicaciones para obtener el siguiente número...');
    
    // Consultar la ruta correcta: mongoSync/ubicaciones/
    const snapshot = await firebaseDb.ref('mongoSync/ubicaciones').once('value');
    const ubicaciones = snapshot.val();
    
    console.log('📊 Datos de Firebase:', ubicaciones ? Object.keys(ubicaciones) : 'null');
    
    if (!ubicaciones) {
      console.log('📍 No hay ubicaciones en mongoSync/ubicaciones, empezando desde 0');
      return 0;
    }
    
    // Obtener todos los números y encontrar el máximo
    const numeros = Object.keys(ubicaciones)
      .map(key => parseInt(key))
      .filter(num => !isNaN(num));
    
    const maxNumber = numeros.length > 0 ? Math.max(...numeros) : -1;
    const nextNumber = maxNumber + 1;
    
    console.log(`📊 Números existentes: [${numeros.sort((a,b) => a-b).join(', ')}]`);
    console.log(`🔢 Máximo número: ${maxNumber}`);
    console.log(`➡️ Siguiente número: ${nextNumber}`);
    
    return nextNumber;
  } catch (error) {
    console.error('❌ Error obteniendo siguiente número:', error);
    return 0;
  }
}

// ============== ENDPOINTS ==============

// 🔥 Endpoint de prueba
app.get('/api/test', async (req, res) => {
  try {
    // Probar conexión a Firebase mongoSync/ubicaciones
    const snapshot = await firebaseDb.ref('mongoSync/ubicaciones').limitToFirst(3).once('value');
    const muestra = snapshot.val();
    
    res.json({ 
      message: '✅ API funcionando correctamente',
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV || 'development',
      port: PORT,
      mongodb: mongoDB ? 'Conectado' : 'Solo Firebase (normal en Railway)',
      firebase: 'Conectado',
      rutaConsultada: 'mongoSync/ubicaciones',
      muestraUbicaciones: muestra,
      endpoints: [
        'GET /api/test',
        'GET /api/ubicaciones',
        'GET /api/ubicaciones/:id',
        'POST /api/ubicaciones',
        'GET /api/next-number'
      ]
    });
  } catch (error) {
    res.status(500).json({
      error: 'Error en test',
      detalles: error.message
    });
  }
});

// 🔢 Endpoint para obtener el siguiente número disponible
app.get('/api/next-number', async (req, res) => {
  try {
    const nextNumber = await getNextAvailableNumber();
    
    res.json({
      nextNumber: nextNumber,
      message: `El siguiente número disponible es: ${nextNumber}`,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Error obteniendo siguiente número:', error);
    res.status(500).json({
      error: 'Error obteniendo siguiente número',
      detalles: error.message
    });
  }
});

// 📝 Endpoint POST para guardar/actualizar ubicación
app.post('/api/ubicaciones', async (req, res) => {
  const nuevoRegistro = req.body;
  
  // Validaciones
  if (!nuevoRegistro._id) {
    return res.status(400).json({ 
      error: '_id es requerido',
      received: nuevoRegistro 
    });
  }
  
  if (!nuevoRegistro.descripcion) {
    return res.status(400).json({ 
      error: 'descripcion es requerida',
      received: nuevoRegistro 
    });
  }

  try {
    // Verificar si ya existe este _id en Firebase
    const snapshot = await firebaseDb.ref('ubicaciones').once('value');
    const ubicacionesExistentes = snapshot.val() || {};
    
    let numeroExistente = null;
    Object.keys(ubicacionesExistentes).forEach(key => {
      if (ubicacionesExistentes[key] && ubicacionesExistentes[key]._id === nuevoRegistro._id) {
        numeroExistente = key;
      }
    });
    
    const ahora = new Date();
    
    // Si ya existe, actualizar; si no, crear nuevo
    const numeroAUsar = numeroExistente || await getNextAvailableNumber();
    
    const registroCompleto = {
      _id: nuevoRegistro._id,
      descripcion: nuevoRegistro.descripcion,
      materiales: nuevoRegistro.materiales || {},
      fechaCreacion: numeroExistente ? ubicacionesExistentes[numeroExistente].fechaCreacion : ahora,
      fechaActualizacion: ahora
    };
    
    // Sanitizar y guardar en Firebase en la ruta correcta: mongoSync/ubicaciones/
    const registroFirebase = sanitizeKeys(registroCompleto);
    await firebaseDb.ref(`mongoSync/ubicaciones/${numeroAUsar}`).set(registroFirebase);
    
    // Guardar en MongoDB también (solo si está disponible)
    try {
      const database = await connectToMongoDB();
      if (database) {
        const collection = database.collection(collectionName);
        await collection.updateOne(
          { _id: nuevoRegistro._id },
          { 
            $set: {
              ...registroCompleto,
              numeroFirebase: parseInt(numeroAUsar)
            }
          },
          { upsert: true }
        );
        console.log('✅ También guardado en MongoDB como respaldo');
      }
    } catch (mongoError) {
      console.log('⚠️ No se pudo guardar en MongoDB (usando solo Firebase)');
    }
    
    console.log(`✅ Registro ${numeroExistente ? 'actualizado' : 'creado'}: ${nuevoRegistro._id} (Número: ${numeroAUsar})`);
    
    res.status(201).json({ 
      mensaje: `Registro ${numeroExistente ? 'actualizado' : 'creado'} exitosamente`,
      _id: nuevoRegistro._id,
      numero: parseInt(numeroAUsar),
      guardadoEn: mongoDB ? ['Firebase ubicaciones/', 'MongoDB'] : ['Firebase ubicaciones/'],
      timestamp: ahora
    });
    
  } catch (error) {
    console.error('❌ Error al guardar:', error);
    res.status(500).json({ 
      error: 'Error interno del servidor',
      detalles: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// 📖 Endpoint GET para consultar una ubicación específica por _id
app.get('/api/ubicaciones/:id', async (req, res) => {
  const { id } = req.params;
  
  if (!id || id.trim() === '') {
    return res.status(400).json({ error: 'ID es requerido' });
  }

  try {
    console.log(`🔍 Buscando ubicación con _id: ${id}`);
    
    // Consultar la ruta correcta: mongoSync/ubicaciones/
    const snapshot = await firebaseDb.ref('mongoSync/ubicaciones').once('value');
    const ubicaciones = snapshot.val();
    
    console.log('📊 Datos Firebase:', ubicaciones ? `${Object.keys(ubicaciones).length} ubicaciones` : 'null');
    
    if (!ubicaciones) {
      return res.status(404).json({ 
        error: 'No hay ubicaciones en mongoSync/ubicaciones',
        id: id,
        timestamp: new Date().toISOString()
      });
    }
    
    // Buscar la ubicación por _id
    let ubicacionEncontrada = null;
    let numeroEncontrado = null;
    
    Object.keys(ubicaciones).forEach(numero => {
      if (ubicaciones[numero] && ubicaciones[numero]._id === id) {
        ubicacionEncontrada = ubicaciones[numero];
        numeroEncontrado = numero;
      }
    });
    
    if (!ubicacionEncontrada) {
      console.log(`⚠️ No se encontró registro con _id: ${id}`);
      return res.status(404).json({ 
        error: 'Ubicación no encontrada',
        id: id,
        ubicacionesDisponibles: Object.keys(ubicaciones).map(num => ({
          numero: num,
          _id: ubicaciones[num]?._id
        })),
        timestamp: new Date().toISOString()
      });
    }
    
    console.log(`✅ Registro encontrado: ${id} (Número: ${numeroEncontrado})`);
    res.json({
      ...ubicacionEncontrada,
      numeroFirebase: parseInt(numeroEncontrado)
    });
    
  } catch (error) {
    console.error('❌ Error al consultar:', error);
    res.status(500).json({ 
      error: 'Error al consultar los datos',
      detalles: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// 📋 Endpoint GET para obtener todas las ubicaciones
app.get('/api/ubicaciones', async (req, res) => {
  try {
    const { limit = 50, skip = 0 } = req.query;
    
    console.log('📋 Consultando todas las ubicaciones desde mongoSync/ubicaciones...');
    
    // Consultar la ruta correcta: mongoSync/ubicaciones/
    const snapshot = await firebaseDb.ref('mongoSync/ubicaciones').once('value');
    const ubicaciones = snapshot.val();
    
    if (!ubicaciones) {
      return res.json({
        data: [],
        total: 0,
        limit: parseInt(limit),
        skip: parseInt(skip),
        source: 'Firebase mongoSync/ubicaciones/',
        timestamp: new Date().toISOString()
      });
    }
    
    // Convertir a array con información del número
    const ubicacionesArray = Object.keys(ubicaciones)
      .map(numero => ({
        ...ubicaciones[numero],
        numeroFirebase: parseInt(numero)
      }))
      .filter(ubicacion => ubicacion._id); // Solo los que tienen _id
    
    const total = ubicacionesArray.length;
    
    // Aplicar paginación
    const ubicacionesPaginadas = ubicacionesArray
      .slice(parseInt(skip), parseInt(skip) + parseInt(limit))
      .sort((a, b) => new Date(b.fechaCreacion || 0) - new Date(a.fechaCreacion || 0));
    
    console.log(`✅ Consultadas ${ubicacionesPaginadas.length} ubicaciones de ${total} total`);
    
    res.json({
      data: ubicacionesPaginadas,
      total: total,
      limit: parseInt(limit),
      skip: parseInt(skip),
      source: 'Firebase mongoSync/ubicaciones/',
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error('❌ Error al consultar ubicaciones:', error);
    res.status(500).json({ 
      error: 'Error al consultar las ubicaciones',
      detalles: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// 🗑️ Endpoint DELETE para eliminar una ubicación
app.delete('/api/ubicaciones/:id', async (req, res) => {
  const { id } = req.params;
  
  if (!id || id.trim() === '') {
    return res.status(400).json({ error: 'ID es requerido' });
  }

  try {
    // Buscar la ubicación para obtener su número
    const snapshot = await firebaseDb.ref('mongoSync/ubicaciones').once('value');
    const ubicaciones = snapshot.val();
    
    if (!ubicaciones) {
      return res.status(404).json({ 
        error: 'No hay ubicaciones en mongoSync/ubicaciones',
        id: id 
      });
    }
    
    let numeroAEliminar = null;
    Object.keys(ubicaciones).forEach(numero => {
      if (ubicaciones[numero] && ubicaciones[numero]._id === id) {
        numeroAEliminar = numero;
      }
    });
    
    if (!numeroAEliminar) {
      return res.status(404).json({ 
        error: 'Ubicación no encontrada',
        id: id 
      });
    }
    
    // Eliminar de Firebase
    await firebaseDb.ref(`mongoSync/ubicaciones/${numeroAEliminar}`).remove();
    
    // Eliminar de MongoDB también (solo si está disponible)
    try {
      const database = await connectToMongoDB();
      if (database) {
        const collection = database.collection(collectionName);
        await collection.deleteOne({ _id: id });
        console.log('✅ También eliminado de MongoDB');
      }
    } catch (mongoError) {
      console.log('⚠️ No se pudo eliminar de MongoDB (usando solo Firebase)');
    }
    
    console.log(`🗑️ Registro eliminado: ${id} (Número: ${numeroAEliminar})`);
    
    res.json({ 
      mensaje: 'Ubicación eliminada exitosamente',
      id: id,
      numero: parseInt(numeroAEliminar),
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error('❌ Error al eliminar:', error);
    res.status(500).json({ 
      error: 'Error al eliminar la ubicación',
      detalles: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Middleware de manejo de errores 404
app.use('*', (req, res) => {
  res.status(404).json({
    error: 'Endpoint no encontrado',
    path: req.originalUrl,
    method: req.method,
    availableEndpoints: [
      'GET /api/test',
      'GET /api/ubicaciones',
      'GET /api/ubicaciones/:id',
      'POST /api/ubicaciones',
      'DELETE /api/ubicaciones/:id',
      'GET /api/next-number'
    ]
  });
});

// Middleware de manejo de errores global
app.use((error, req, res, next) => {
  console.error('❌ Error no manejado:', error);
  res.status(500).json({
    error: 'Error interno del servidor',
    message: error.message,
    timestamp: new Date().toISOString()
  });
});

// Función para iniciar el servidor (CORREGIDA PARA RAILWAY)
async function startServer() {
  try {
    // ✅ Intentar conectar a MongoDB pero NO fallar si no se puede
    try {
      await connectToMongoDB();
      console.log('✅ MongoDB conectado como respaldo');
    } catch (error) {
      console.log('⚠️ MongoDB no disponible, usando solo Firebase');
      console.log('📡 Esto es normal en Railway sin MongoDB configurado');
    }
    
    app.listen(PORT, '0.0.0.0', () => {
      console.log('🚀 ============================================');
      console.log(`✅ Servidor corriendo en puerto ${PORT}`);
      console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`📡 API disponible en puerto ${PORT}/api`);
      console.log(`🧪 Test endpoint: puerto ${PORT}/api/test`);
      console.log(`🔢 Next number: puerto ${PORT}/api/next-number`);
      console.log('🔥 Firebase: Conectado a mongoSync/ubicaciones/');
      console.log('🍃 MongoDB: ' + (mongoDB ? 'Conectado como respaldo' : 'Solo Firebase (OK)'));
      console.log('🚀 ============================================');
    });
  } catch (error) {
    console.error('❌ Error crítico al iniciar el servidor:', error);
    process.exit(1);
  }
}

// Manejo graceful de cierre del servidor
process.on('SIGINT', async () => {
  console.log('\n🛑 Cerrando servidor...');
  
  if (mongoClient) {
    await mongoClient.close();
    console.log('✅ Conexión MongoDB cerrada');
  }
  
  console.log('👋 Servidor cerrado correctamente');
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\n🛑 Señal SIGTERM recibida, cerrando servidor...');
  
  if (mongoClient) {
    await mongoClient.close();
  }
  
  process.exit(0);
});

// Iniciar el servidor
startServer().catch(console.error);