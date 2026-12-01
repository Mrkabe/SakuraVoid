const mongoose = require('mongoose');
const Episode = require('../models/episode');
const Anime = require('../models/anime');
const { eliminarArchivoPublico } = require('../libs/storage');
const logger = require('../libs/logger');

const MAX_TITULO = 150;
const MAX_NUMERO = 100000;

const isValidObjectId = id => typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);

const urlDeVideo = filename => `/storage/videos/${encodeURIComponent(filename)}`;

// Validación de entrada (T-09, RS-10).
function validarTitulo(title, { opcional = false } = {}) {
  if (opcional && title === undefined) return null;
  if (typeof title !== 'string' || !title.trim()) return 'El título es obligatorio';
  if (title.trim().length > MAX_TITULO) return `El título no puede superar ${MAX_TITULO} caracteres`;
  return null;
}

function convertirNumero(number, { opcional = false } = {}) {
  if (opcional && number === undefined) return { valor: undefined };
  const valor = Number(number);
  if (!Number.isInteger(valor) || valor < 1 || valor > MAX_NUMERO) {
    return { error: `El número de episodio debe ser un entero entre 1 y ${MAX_NUMERO}` };
  }
  return { valor };
}

// Busca el episodio y comprueba que el usuario sea dueño del anime (T-08).
async function episodioPropio(req, res) {
  if (!isValidObjectId(req.params.id)) {
    res.status(400).json({ error: 'ID de episodio inválido' });
    return null;
  }

  const episode = await Episode.findById(req.params.id).populate('anime', 'uploadedBy');
  if (!episode) {
    res.status(404).json({ error: 'Episodio no encontrado' });
    return null;
  }

  if (!episode.anime?.uploadedBy || !episode.anime.uploadedBy.equals(req.user._id)) {
    res.status(403).json({ error: 'No tienes permiso para modificar este episodio' });
    return null;
  }

  return episode;
}

exports.createEpisode = async (req, res) => {
  const { title, number, anime } = req.body ?? {};

  if (!req.file) {
    return res.status(400).json({ error: 'Debes subir un archivo de video.' });
  }

  const errorTitulo = validarTitulo(title);
  if (errorTitulo) return res.status(400).json({ error: errorTitulo });

  const numero = convertirNumero(number);
  if (numero.error) return res.status(400).json({ error: numero.error });

  if (!isValidObjectId(anime)) {
    return res.status(400).json({ error: 'ID de anime inválido' });
  }

  try {
    const animeDoc = await Anime.findById(anime);
    if (!animeDoc) return res.status(404).json({ error: 'Anime no encontrado' });

    if (!animeDoc.uploadedBy || !animeDoc.uploadedBy.equals(req.user._id)) {
      // El archivo subido se borra automáticamente al responder con error (T-17).
      return res.status(403).json({ error: 'No puedes agregar episodios a un anime que no es tuyo' });
    }

    const newEpisode = await new Episode({
      title: title.trim(),
      number: numero.valor,
      anime: animeDoc._id,
      videoUrl: urlDeVideo(req.file.filename)
    }).save();

    animeDoc.episodes.push(newEpisode._id);
    await animeDoc.save();

    res.status(201).json({ message: 'Episodio creado correctamente', episode: newEpisode });
  } catch (err) {
    logger.error('error_crear_episodio', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al crear episodio' });
  }
};

exports.getEpisodesByAnime = async (req, res) => {
  if (!isValidObjectId(req.params.animeId)) {
    return res.status(400).json({ error: 'ID de anime inválido' });
  }

  try {
    const episodes = await Episode.find({ anime: req.params.animeId }).sort('number');
    res.status(200).json(episodes);
  } catch (err) {
    logger.error('error_listar_episodios', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al obtener episodios' });
  }
};

exports.deleteEpisode = async (req, res) => {
  try {
    const episode = await episodioPropio(req, res);
    if (!episode) return;

    await episode.deleteOne();
    await Anime.updateOne({ _id: episode.anime._id }, { $pull: { episodes: episode._id } });
    await eliminarArchivoPublico(episode.videoUrl, 'videos').catch(() => {});

    logger.info('episodio_eliminado', { ...logger.contexto(req), episodio: String(episode._id) });
    res.status(200).json({ message: 'Episodio eliminado correctamente' });
  } catch (err) {
    logger.error('error_eliminar_episodio', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al eliminar episodio' });
  }
};

exports.updateEpisode = async (req, res) => {
  const { title, number } = req.body ?? {};

  const errorTitulo = validarTitulo(title, { opcional: true });
  if (errorTitulo) return res.status(400).json({ error: errorTitulo });

  const numero = convertirNumero(number, { opcional: true });
  if (numero.error) return res.status(400).json({ error: numero.error });

  try {
    const episode = await episodioPropio(req, res);
    if (!episode) return;

    const videoAnterior = episode.videoUrl;
    if (title !== undefined) episode.title = title.trim();
    if (numero.valor !== undefined) episode.number = numero.valor;
    if (req.file) episode.videoUrl = urlDeVideo(req.file.filename);

    await episode.save();

    // Borra el video anterior si se reemplazó (T-16).
    if (req.file && videoAnterior !== episode.videoUrl) {
      await eliminarArchivoPublico(videoAnterior, 'videos').catch(() => {});
    }

    res.status(200).json({ message: 'Episodio actualizado', episode });
  } catch (err) {
    logger.error('error_actualizar_episodio', { ...logger.contexto(req), mensaje: err.message });
    res.status(500).json({ error: 'Error al actualizar episodio' });
  }
};
