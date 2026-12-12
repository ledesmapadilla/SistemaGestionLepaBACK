import { Router } from "express";
import { obtenerEscalas, guardarEscala } from "../controllers/escalaVacaciones.controller.js";

const router = Router();

router.get("/", obtenerEscalas);
router.put("/:anio", guardarEscala);

export default router;
