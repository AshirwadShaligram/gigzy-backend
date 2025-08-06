import express from "express";
import "@dotenvx/dotenvx/config.js";
import cors from "cors";
import cookieParser from "cookie-parser";
import bodyParser from "body-parser";
import prisma from "./db/prisma.js";

// import routes
import authRoutes from "./routes/authRoutes.js";
import gigRoutes from "./routes/gigRoutes.js";
import reviewRoutes from "./routes/reviewRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";

// Variables
const app = express();
const PORT = process.env.PORT;

// Middleware
app.use(bodyParser.json({ limit: "50mb" }));
app.use(bodyParser.urlencoded({ limit: "50mb", extended: true }));
app.use(cookieParser());
app.use(
  cors({
    origin: process.env.FRONTEND_URL,
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

// Routes
app.use("/gigzy/auth", authRoutes);
app.use("/gigzy/gig", gigRoutes);
app.use("/gigzy/reviews", reviewRoutes);
app.use("/gigzy/orders", orderRoutes);

// Base URL for backend
app.get("/", (req, res) => {
  res.send("Server for Online marketplace for freelancers");
});

async function main() {
  try {
    await prisma.$connect();
    app.listen(PORT, () => {
      console.log(`Server is running on port: ${PORT}`);
    });
  } catch (error) {
    console.error("Database connection failed", error);
    process.exit(1);
  }
}

main();
