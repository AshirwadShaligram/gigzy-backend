import express from "express";
import {
  getUser,
  login,
  logout,
  refreshToken,
  register,
  updateUserProfile,
} from "../controllers/authController.js";
import { protect } from "../middleware/authMiddleware.js";
import upload from "../middleware/multer.js";

const router = express.Router();

router.post("/register", register);
router.post("/login", login);
router.post("/logout", logout);
router.post("/refresh", refreshToken);
router.get("/get-profile", protect, getUser);
router.put("/update-profile", protect, updateUserProfile);

export default router;
