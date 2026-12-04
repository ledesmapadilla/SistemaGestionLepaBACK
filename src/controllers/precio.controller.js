import Precio from "../models/precio.js";

// CREATE
export const crearPrecio = async (req, res) => {
  try {
    const nuevoPrecio = new Precio(req.body);
    await nuevoPrecio.save();

    res.status(201).json({
      msg: "Precio creado correctamente",
      precio: nuevoPrecio,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al crear precio" });
  }
};

// READ - obtener todos
export const obtenerPrecios = async (req, res) => {
  try {
    // La lista se registra al guardar variables / personal / consumos (no acá:
    // recalcular en cada lectura hacía lentas Obras y Precios).
    // ?vigente=1 → solo la lista más reciente (Obras no necesita el historial).
    if (req.query.vigente) {
      const ultimo = await Precio.findOne({}, "nombre").sort({ fecha: -1, createdAt: -1 }).lean();
      const vigente = ultimo ? await Precio.find({ nombre: ultimo.nombre }).lean() : [];
      return res.status(200).json(vigente);
    }
    const precios = await Precio.find().sort({ fecha: -1 }).lean();
    res.status(200).json(precios);
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al obtener precios" });
  }
};

// UPDATE
export const editarPrecio = async (req, res) => {
  try {
    const precioActualizado = await Precio.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true }
    );

    res.status(200).json({
      msg: "Precio actualizado",
      precio: precioActualizado,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al editar precio" });
  }
};

// DELETE
export const eliminarPrecio = async (req, res) => {
  try {
    await Precio.findByIdAndDelete(req.params.id);
    res.status(200).json({ msg: "Precio eliminado" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al eliminar precio" });
  }
};
