const mongoose = require("mongoose");

const episodeSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 150,
  },
  number: {
    type: Number,
    required: true,
    min: 1,
    max: 100000,
    validate: { validator: Number.isInteger, message: 'El número de episodio debe ser entero' },
  },
  videoUrl: {
    type: String,
    required: true,
  },
  anime: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "anime",
    required: true,
  },
});

const Episode = mongoose.model('Episode', episodeSchema);
module.exports = Episode;
