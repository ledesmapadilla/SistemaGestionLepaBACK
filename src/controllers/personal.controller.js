import Personal from "../models/personal.js";
import { asegurarProveedorDePersonal } from "../helpers/proveedorDePersonal.js";
import { registrarListaPrecios } from "../helpers/listaPrecios.js";

export const crearPersonal = async (req, res) => {
  try {
    const hoy = new Date();
    const fechaHoy = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
    // La fecha de alta la carga el usuario en el modal; si no vino, se usa hoy.
    const nuevoPersonal = new Personal({
      ...req.body,
      fechaAlta: req.body.fechaAlta || fechaHoy,
    });
    await nuevoPersonal.save();
    // El valor hora promedio del personal entra en la lista de precios.
    await registrarListaPrecios();
    // También queda dado de alta como proveedor. Si falla, la persona ya está
    // creada: se registra el error pero no se corta el alta.
    try {
      await asegurarProveedorDePersonal(nuevoPersonal.nombre);
    } catch (errorProveedor) {
      console.error("No se pudo crear el proveedor del personal:", errorProveedor);
    }
    res.status(201).json({
      msg: "Personal creado correctamente",
      personal: nuevoPersonal,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al crear personal" });
  }
};

// El array `semanal` (historial de sueldos) es lo más pesado del documento.
// Con ?campos=nombre,activo las páginas que solo arman un select lo evitan.
const proyeccionDesdeCampos = (campos) => {
  if (!campos) return null;
  const lista = campos
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
  return lista.length > 0 ? lista.join(" ") : null;
};

// READ - obtener todos
export const obtenerPersonal = async (req, res) => {
  try {
    const { nombre, semanal, campos } = req.query;

    let filtros = {};

    if (nombre) {
      filtros.nombre = { $regex: nombre, $options: "i" };
    }

   

    if (semanal) {
      filtros["semanal.valor"] = Number(semanal);
    }

    const consulta = Personal.find(filtros);
    const proyeccion = proyeccionDesdeCampos(campos);
    if (proyeccion) consulta.select(proyeccion);

    const personal = await consulta.lean();

    res.status(200).json(personal);
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al obtener personal" });
  }
};


// UPDATE
export const editarPersonal = async (req, res) => {
  try {
    const updateData = { ...req.body };

    if (updateData.activo === false) {
      const actual = await Personal.findById(req.params.id);
      if (actual && actual.activo !== false && !actual.fechaDesactivado) {
        const hoy = new Date();
        updateData.fechaDesactivado = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
      }
    } else if (updateData.activo === true) {
      updateData.fechaDesactivado = null;
    }

    const personalActualizado = await Personal.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true }
    );

    // Sueldo o alta/baja (solo los activos cuentan) cambian la lista de precios.
    if (updateData.semanal !== undefined || updateData.activo !== undefined) {
      await registrarListaPrecios();
    }

    res.status(200).json({
      msg: "Personal actualizado",
      personal: personalActualizado,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al editar personal" });
  }
};

// DELETE
export const eliminarPersonal = async (req, res) => {
  try {
    await Personal.findByIdAndDelete(req.params.id);
    await registrarListaPrecios();
    res.status(200).json({ msg: "Personal eliminado" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al eliminar personal" });
  }
};
