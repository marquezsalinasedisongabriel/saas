import express from "express";
import axios from "axios";
import { db } from "../db/index.js";
import { logger } from "../logger.js";

const router = express.Router();

const FB_APP_ID = process.env.FB_APP_ID;
const FB_APP_SECRET = process.env.FB_APP_SECRET;
const FB_REDIRECT_URI = process.env.FB_REDIRECT_URI;




export default router;
