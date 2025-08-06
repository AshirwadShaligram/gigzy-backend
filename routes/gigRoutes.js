import express from "express";
import {
  createGig,
  getAllGigs,
  getGigById,
  getGigsByUser,
  getMyGigs,
  updateGig,
  deleteGig,
} from "../controllers/gigController.js";
import upload from "../middleware/multer.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

// Public routes
router.get("/", getAllGigs);
router.get("/:id", getGigById);
router.get("/user/:userId", getGigsByUser);

// Protected routes (require authentication)
router.post("/", protect, createGig);
router.get("/my/gigs", protect, getMyGigs);
router.put("/:id", protect, updateGig);
router.delete("/:id", protect, deleteGig);

router.post("/upload", protect, upload.array("images", 5), createGig);
router.put("/upload/:id", protect, upload.array("images", 5), updateGig);

export default router;
