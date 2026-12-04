import mongoose from "mongoose";
import Variable from "../models/variable.js";
import { regexTexto } from "../helpers/textoFlexible.js";
import { registrarListaPrecios } from "../helpers/listaPrecios.js";

// El historial de una variable se modifica de a un valor ($push / $pull), nunca
// reemplazando el array entero: el precio del gasoil se edita desde Variables y
// desde la página Gasoil, y si una pantalla vieja mandara el array completo
// pisaría lo que se cargó en la otra.

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

// Normaliza y valida un valor del historial. Devuelve { item } o { error }.
const armarItem = (raw = {}) => {
  const valor = Number(raw.valor);
  const fecha = (raw.fecha || "").toString().slice(0, 10);
  if (raw.valor === "" || raw.valor == null || isNaN(valor) || valor < 0) {
    return { error: "El valor tiene que ser un número mayor o igual a 0." };
  }
  if (!FECHA_RE.test(fecha)) return { error: "La fecha es obligatoria (AAAA-MM-DD)." };
  return { item: { valor, fecha, observaciones: (raw.observaciones || "").toString().trim() } };
};

// CREATE
export const crearVariable = async (req, res) => {
  try {
    const nombre = (req.body.variable || "").toString().trim();
    if (!nombre) return res.status(400).json({ msg: "La variable es obligatoria" });

    const existe = await Variable.findOne({ variable: regexTexto(nombre) }).lean();
    if (existe) return res.status(400).json({ msg: `Ya existe la variable "${existe.variable}"` });

    const historial = [];
    for (const raw of Array.isArray(req.body.historial) ? req.body.historial : []) {
      const { item, error } = armarItem(raw);
      if (error) return res.status(400).json({ msg: error });
      historial.push(item);
    }

    const nuevaVariable = new Variable({ variable: nombre, historial });
    await nuevaVariable.save();
    // Las variables (Sullair, dólar, gasoil) entran en la lista de precios.
    await registrarListaPrecios();

    res.status(201).json({
      msg: "Variable creada correctamente",
      variable: nuevaVariable,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al crear variable" });
  }
};

// READ - obtener todas
export const obtenerVariables = async (req, res) => {
  try {
    const variables = await Variable.find();
    res.status(200).json(variables);
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al obtener variables" });
  }
};

// UPDATE - solo el nombre. El historial no se toca por acá (ver arriba).
export const editarVariable = async (req, res) => {
  try {
    const nombre = (req.body.variable || "").toString().trim();
    if (!nombre) return res.status(400).json({ msg: "La variable es obligatoria" });

    const otra = await Variable.findOne({
      _id: { $ne: req.params.id },
      variable: regexTexto(nombre),
    }).lean();
    if (otra) return res.status(400).json({ msg: `Ya existe la variable "${otra.variable}"` });

    const variableActualizada = await Variable.findByIdAndUpdate(
      req.params.id,
      { $set: { variable: nombre } },
      { new: true }
    );
    if (!variableActualizada) return res.status(404).json({ msg: "Variable no encontrada" });
    await registrarListaPrecios();

    res.status(200).json({
      msg: "Variable actualizada",
      variable: variableActualizada,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al editar variable" });
  }
};

// POST /:id/historial — agrega uno o varios valores al historial.
// Body: { valor, fecha, observaciones } o { items: [ ... ] }.
export const agregarHistorial = async (req, res) => {
  try {
    const crudos = Array.isArray(req.body.items) ? req.body.items : [req.body];
    if (crudos.length === 0) return res.status(400).json({ msg: "No hay valores para agregar" });

    const items = [];
    for (const raw of crudos) {
      const { item, error } = armarItem(raw);
      if (error) return res.status(400).json({ msg: error });
      items.push(item);
    }

    const actualizada = await Variable.findByIdAndUpdate(
      req.params.id,
      { $push: { historial: { $each: items } } },
      { new: true }
    );
    if (!actualizada) return res.status(404).json({ msg: "Variable no encontrada" });

    await registrarListaPrecios();
    res.status(200).json({ msg: "Valor agregado", variable: actualizada });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al agregar el valor" });
  }
};

// DELETE /:id/historial/:itemId — borra un valor puntual del historial.
export const borrarHistorial = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.itemId)) {
      return res.status(400).json({ msg: "Valor inválido" });
    }
    const actualizada = await Variable.findByIdAndUpdate(
      req.params.id,
      { $pull: { historial: { _id: req.params.itemId } } },
      { new: true }
    );
    if (!actualizada) return res.status(404).json({ msg: "Variable no encontrada" });

    await registrarListaPrecios();
    res.status(200).json({ msg: "Valor borrado", variable: actualizada });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al borrar el valor" });
  }
};

// DELETE
export const eliminarVariable = async (req, res) => {
  try {
    await Variable.findByIdAndDelete(req.params.id);
    await registrarListaPrecios();
    res.status(200).json({ msg: "Variable eliminada" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al eliminar variable" });
  }
};
