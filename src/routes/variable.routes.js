import { Router } from "express";
import {
  crearVariable,
  obtenerVariables,
  editarVariable,
  eliminarVariable,
  agregarHistorial,
  borrarHistorial,
} from "../controllers/variable.controller.js";

const router = Router();

router.get("/", obtenerVariables);
router.post("/", crearVariable);
router.put("/:id", editarVariable);
router.delete("/:id", eliminarVariable);
router.post("/:id/historial", agregarHistorial);
router.delete("/:id/historial/:itemId", borrarHistorial);

export default router;
