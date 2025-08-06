import express from "express";
import {
  createOrder,
  getMyOrders,
  updateOrderStatus,
  cancelOrder,
  getOrderAnalytics,
} from "../controllers/orderController.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.post("/", protect, createOrder);
router.get("/my-orders", protect, getMyOrders);
router.put("/:id/status", protect, updateOrderStatus);
router.put("/:id/cancel", protect, cancelOrder);
router.get("/analytics", protect, getOrderAnalytics);
// router.post("/stripe/webhook", handlePaymentWebhook); // No auth for webhooks

export default router;
