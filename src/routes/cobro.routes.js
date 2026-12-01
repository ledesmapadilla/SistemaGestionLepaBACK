import { Router } from "express";
import { obtenerCobros, crearCobro, editarCobro, eliminarCobro, recalcularTodasLasFacturas, actualizarEstadoMedioPago, editarCheque, borrarCheque, obtenerChequesEnCartera } from "../controllers/cobro.controller.js";

const router = Router();

router.get("/recalcular-todo", recalcularTodasLasFacturas);
router.get("/cheques-en-cartera", obtenerChequesEnCartera);
router.get("/", obtenerCobros);
router.post("/", crearCobro);
router.put("/:id", editarCobro);
router.delete("/:id", eliminarCobro);
router.patch("/:cobroId/medio/:medioIndex", actualizarEstadoMedioPago);
router.put("/:cobroId/cheque/:medioIndex", editarCheque);
router.delete("/:cobroId/cheque/:medioIndex", borrarCheque);

export default router;
