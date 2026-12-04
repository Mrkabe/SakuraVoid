const mongoose = require('mongoose');

function connectToMongo() {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    return Promise.reject(new Error('MONGO_URI no está configurada'));
  }

  return mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000
  });
}

module.exports = connectToMongo;
