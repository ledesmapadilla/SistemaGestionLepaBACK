import { Router } from "express";
import { obtenerGastoSemanal, guardarGastoSemanal, listarAnticipos } from "../controllers/gastoSemanal.controller.js";

const router = Router();

router.get("/", obtenerGastoSemanal);
router.get("/anticipos", listarAnticipos);
router.post("/", guardarGastoSemanal);

export default router;
