const Anime = require('../models/anime');
const Episode = require('../models/episode');
const mongoose = require('mongoose');
const path = require('path');
const User = require('../models/user');
const { eliminarArchivoPublico } = require('../libs/storage');
const logger = require('../libs/logger');

const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

const MAX_TITLE_LENGTH = 150;
const MAX_DESCRIPTION_LENGTH = 5000;

const getPublicFileUrl = (directory, filename) =>
  `/storage/${directory}/${encodeURIComponent(filename)}`;

// Borra un archivo subido a partir de su URL pública o de su ruta en disco.
const removeStoredFile = async (fileUrl, directory) => {
  if (!fileUrl) return;
  const url = path.isAbsolute(fileUrl) ? `/storage/${directory}/${path.basename(fileUrl)}` : fileUrl;
  await eliminarArchivoPublico(url, directory);
};

const validateAnimeFields = (title, description, { allowMissingTitle = false } = {}) => {
  if (!allowMissingTitle || title !== undefined) {
    if (typeof title !== 'string' || !title.trim()) {
      return 'El título es obligatorio';
    }
    if (title.trim().length > MAX_TITLE_LENGTH) {
      return `El título no puede superar ${MAX_TITLE_LENGTH} caracteres`;
    }
  }

  if (description !== undefined && typeof description !== 'string') {
    return 'La descripción debe ser texto';
  }

  if (typeof description === 'string' && description.length > MAX_DESCRIPTION_LENGTH) {
    return `La descripción no puede superar ${MAX_DESCRIPTION_LENGTH} caracteres`;
  }

  return null;
};

const invalidIdResponse = (res) =>
  res.status(400).json({ error: 'ID de anime inválido' });

// Crear un anime
exports.createAnime = async (req, res) => {
  const { title, description } = req.body;

  if (!req.user || !req.file) {
    return res.status(400).json({ error: 'Faltan campos requeridos' });
  }

  const validationError = validateAnimeFields(title, description);
  if (validationError) return res.status(400).json({ error: validationError });

  try {
    const newAnime = new Anime({
      title: title.trim(),
      description: description?.trim(),
      uploadedBy: req.user._id,
      imgUrl: getPublicFileUrl('imgs', req.file.filename),
      episodes: []
    });

    await newAnime.save();
    res.status(201).json(newAnime);
  } catch (err) {
    await removeStoredFile(req.file.path, 'imgs').catch(cleanupErr =>
      console.error('Error al limpiar imagen fallida:', cleanupErr)
    );
    logger.error('error_animes', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al guardar el anime' });
  }
};

// Obtener todos los animes
exports.getAllAnimes = async (req, res) => {
  try {
    const animes = await Anime.find()
      .populate('uploadedBy', 'name')
      .populate('episodes');

    res.json(animes);
  } catch (err) {
    logger.error('error_animes', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al obtener animes' });
  }
};

// Obtener un anime por ID
exports.getAnimeById = async (req, res) => {
  const id = req.params.id;

  if (!isValidObjectId(id)) return invalidIdResponse(res);

  try {
    const anime = await Anime.findById(id)
      .populate('uploadedBy', 'name')
      .populate('episodes');

    if (!anime) return res.status(404).json({ error: 'Anime no encontrado' });
    res.json(anime);
  } catch (err) {
    logger.error('error_animes', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al buscar anime' });
  }
};

// Eliminar anime y sus episodios
exports.deleteAnime = async (req, res) => {
  const id = req.params.id;

  if (!isValidObjectId(id)) return invalidIdResponse(res);

  try {
    const anime = await Anime.findById(id);
    if (!anime) return res.status(404).json({ error: 'Anime no encontrado' });

    if (!anime.uploadedBy || !req.user || !anime.uploadedBy.equals(req.user._id)) {
      return res.status(403).json({ error: 'No tienes permiso para eliminar este anime' });
    }

    const episodios = await Episode.find({ anime: anime._id }).select('videoUrl').lean();

    await Episode.deleteMany({ anime: anime._id });
    await Anime.deleteOne({ _id: anime._id });
    await User.updateMany({ favoritos: anime._id }, { $pull: { favoritos: anime._id } });

    // Borra también la portada y los videos del disco (T-16).
    await Promise.allSettled([
      removeStoredFile(anime.imgUrl, 'imgs'),
      ...episodios.map(e => removeStoredFile(e.videoUrl, 'videos'))
    ]);

    logger.info('anime_eliminado', { ...logger.contexto(req), anime: String(anime._id), episodios: episodios.length });
    res.json({ message: 'Anime eliminado correctamente' });
  } catch (err) {
    logger.error('error_animes', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al eliminar el anime y sus episodios' });
  }
};

// Actualizar anime
exports.updateAnime = async (req, res) => {
  const animeId = req.params.id;
  const { title, description } = req.body;

  if (!isValidObjectId(animeId)) return invalidIdResponse(res);

  const validationError = validateAnimeFields(title, description, { allowMissingTitle: true });
  if (validationError) return res.status(400).json({ error: validationError });

  try {
    const anime = await Anime.findById(animeId);
    if (!anime) return res.status(404).json({ error: 'Anime no encontrado' });

    if (!anime.uploadedBy || !req.user || !anime.uploadedBy.equals(req.user._id)) {
      return res.status(403).json({ error: 'No autorizado para modificar este anime' });
    }

    if (title !== undefined) {
      anime.title = title.trim();
    }

    if (description !== undefined) {
      anime.description = description.trim();
    }

    const previousImageUrl = anime.imgUrl;
    if (req.file) {
      anime.imgUrl = getPublicFileUrl('imgs', req.file.filename);
    }

    await anime.save();

    if (req.file && previousImageUrl !== anime.imgUrl) {
      await removeStoredFile(previousImageUrl, 'imgs').catch(cleanupErr =>
        console.error('Error al eliminar imagen anterior:', cleanupErr)
      );
    }

    res.status(200).json({ message: 'Anime actualizado correctamente', anime });
  } catch (err) {
    await removeStoredFile(req.file?.path, 'imgs').catch(cleanupErr =>
      console.error('Error al limpiar imagen fallida:', cleanupErr)
    );
    logger.error('error_animes', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al actualizar anime' });
  }
};
