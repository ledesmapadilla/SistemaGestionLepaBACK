import EscalaVacaciones from "../models/escalaVacaciones.js";

// Todas las escalas, de la más vieja a la más nueva. Son pocas filas.
export const obtenerEscalas = async (req, res) => {
  try {
    const escalas = await EscalaVacaciones.find().sort({ anio: 1 }).lean();
    res.status(200).json(escalas);
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al obtener la escala de vacaciones" });
  }
};

// Guarda la escala que rige desde :anio (crea o pisa la de ese año). Los años
// siguientes la heredan mientras no tengan una propia.
export const guardarEscala = async (req, res) => {
  try {
    const anio = Number(req.params.anio);
    const dias = (req.body.dias || []).map(Number);
    if (!Number.isInteger(anio) || dias.length !== 4 || dias.some((n) => !Number.isFinite(n) || n < 0)) {
      return res.status(400).json({ msg: "Año o días inválidos" });
    }
    const escala = await EscalaVacaciones.findOneAndUpdate(
      { anio },
      { anio, dias },
      { new: true, upsert: true, runValidators: true }
    );
    res.status(200).json({ msg: "Escala guardada", data: escala });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al guardar la escala de vacaciones" });
  }
};
