import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient({
  log: ["info", "warn", "error"],
  datasources: {
    db: {
      url: process.env.DATABASE_URL + "?connection_limit=10&pool_timeout=10",
    },
  },
  transactionOptions: {
    maxWait: 5000,
    timeout: 10000,
  },
});

// Connection test
prisma
  .$connect()
  .then(() => console.log("Database connected successfully"))
  .catch((err) => {
    console.error("Database connection failed:", err);
    process.exit(1);
  });

process.on("beforeExit", async () => {
  await prisma.$disconnect();
});

prisma.$use(async (params, next) => {
  try {
    return await next(params);
  } catch (error) {
    if (error.code === "P1001") {
      console.error("Database connection lost, attempting to reconnect...");
      await prisma.$disconnect();
      await prisma.$connect();
      return await next(params);
    }
    throw error;
  }
});

export default prisma;
