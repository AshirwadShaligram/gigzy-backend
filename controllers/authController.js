import prisma from "../db/prisma.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { uploadImage } from "../middleware/cloudinary.js";

// Config
const { JWT_SECRET, JWT_EXPIRES_IN, REFRESH_TOKEN_EXPIRES_IN, NODE_ENV } =
  process.env;

// functions for generating access token and refresh token
const generateAccessToken = (userId) => {
  return jwt.sign({ userId }, JWT_SECRET, {
    expiresIn: JWT_EXPIRES_IN,
  });
};

const generateRefreshToken = (userId) => {
  const uniqueData = {
    userId,
    timestamp: Date.now(),
    random: Math.random().toString(36).substring(2, 15),
  };
  return jwt.sign(uniqueData, JWT_SECRET, { expiresIn: "7d" });
};

// Helper function to convert timespan strings to milliseconds
const parseTimespanToMs = (timespan) => {
  const match = timespan.match(/^(\d+)([smhd])$/);
  if (!match) return 15 * 60 * 1000;

  const value = parseInt(match[1]);
  const unit = match[2];

  switch (unit) {
    case "s":
      return value * 1000;
    case "m":
      return value * 60 * 1000;
    case "h":
      return value * 60 * 60 * 1000;
    case "d":
      return value * 24 * 60 * 60 * 1000;
    default:
      return 15 * 60 * 1000;
  }
};

// Set refresh cookies
const setCookies = (res, refreshToken) => {
  const isProduction = NODE_ENV === "production";

  res.cookie("refreshToken", refreshToken, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "strict" : "lax",
    maxAge: parseTimespanToMs(REFRESH_TOKEN_EXPIRES_IN),
    path: "/gigzy/auth/refresh",
  });
};

// Helper function to convert base64 to buffer
const base64ToBuffer = (base64String) => {
  const base64Data = base64String.replace(/^data:image\/[a-z]+;base64,/, "");
  return Buffer.from(base64Data, "base64");
};

// User registration
const register = async (req, res) => {
  try {
    const { email, name, password, role } = req.body;

    // validate input
    if (!name || !email || !password || !role) {
      return res
        .status(400)
        .json({ error: "Name, email, password and role are required" });
    }

    // Checking if user exists
    const existingUser = await prisma.user.findFirst({
      where: { email },
    });

    if (existingUser) {
      return res
        .status(409)
        .json({ error: "User with this email already exists" });
    }

    // encrypting the password
    const hashPassword = await bcrypt.hash(password, 12);

    // Create new User
    const user = await prisma.user.create({
      data: {
        name,
        email,
        password: hashPassword,
        role,
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
      },
    });

    //   Generate tokens
    const accessToken = generateAccessToken(user.id);
    const refreshToken = generateRefreshToken(user.id);

    // Store refresh token
    await prisma.refreshToken.create({
      data: {
        token: refreshToken,
        userId: user.id,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    delete user.password;

    setCookies(res, refreshToken);

    res.status(201).json({
      user,
      accessToken,
    });
  } catch (err) {
    console.error("Registration Failed...", err);
    res.status(500).json({ error: "Internal server error" });
  }
};

// User login
const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Validating input
    if (!email || !password) {
      return res.status(400).json({ error: "email and password required" });
    }

    // Find user
    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        name: true,
        email: true,
        password: true,
        role: true,
        avatar: true,
        bio: true,
        completedProjects: true,
        rating: true,
        skills: true,
        reviewsReceived: {
          include: {
            client: {
              select: {
                id: true,
                avatar: true,
                name: true,
              },
            },
            gig: {
              select: {
                title: true,
              },
            },
          },
        },
      },
    });

    // Check if user exists
    if (!user) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    // Verify password
    const passwordValid = await bcrypt.compare(password, user.password);

    // If password is incorrect send response "Invalid credentials"
    if (!passwordValid) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    // Generate token
    const accessToken = generateAccessToken(user.id);
    const refreshToken = generateRefreshToken(user.id);

    // Store refresh token and update last login
    await prisma.$transaction([
      prisma.refreshToken.create({
        data: {
          token: refreshToken,
          userId: user.id,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: { lastLogin: new Date() },
      }),
    ]);

    // Set cookies
    setCookies(res, refreshToken);

    // Remove sensitive data
    delete user.password;

    // Send response with all the data
    res.json({
      user,
      accessToken,
    });
  } catch (error) {
    console.error("Login error: ", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

// User logout
const logout = async (req, res) => {
  const isProduction = NODE_ENV === "production";

  try {
    const { refreshToken } = req.cookies;

    res.clearCookie("refreshToken", {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "strict" : "lax",
      path: "/gigzy/auth/refresh",
    });

    if (refreshToken) {
      await prisma.refreshToken.updateMany({
        where: {
          token: refreshToken,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    }

    res.json({ message: "Logged out successfully" });
  } catch (error) {
    console.error("logout error: ", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

// Refresh token
const refreshToken = async (req, res) => {
  try {
    const { refreshToken: oldRefreshToken } = req.cookies;

    if (!oldRefreshToken) {
      return res.status(401).json({ error: "Refresh token required" });
    }

    // Verify token
    let payload;
    try {
      payload = jwt.verify(oldRefreshToken, JWT_SECRET);
    } catch (err) {
      return res.status(401).json({ error: "Invalid refresh token" });
    }

    // Find token in database
    const tokenRecord = await prisma.refreshToken.findFirst({
      where: {
        token: oldRefreshToken,
        userId: payload.userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    });

    if (!tokenRecord) {
      return res.status(401).json({ error: "Invalid refresh token" });
    }

    // Check if user is still active
    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        name: true,
        email: true,
        isActive: true,
      },
    });

    if (!user) {
      return res.status(401).json({ error: "User not found or inactive" });
    }

    // Generate new access token
    const newAccessToken = generateAccessToken(payload.userId);

    // Retry logic
    let attempts = 0;
    const maxAttempts = 3;
    let newRefreshToken;
    let success = false;

    while (attempts < maxAttempts && !success) {
      try {
        newRefreshToken = jwt.sign(
          {
            userId: payload.userId,
            timestamp: Date.now(),
            random: Math.random().toString(36).substring(2, 15),
          },
          JWT_SECRET,
          { expiresIn: "7d" }
        );

        // Try to execute the transition
        await prisma.$transaction([
          prisma.refreshToken.update({
            where: { id: tokenRecord.id },
            data: { revokedAt: new Date() },
          }),
          prisma.refreshToken.create({
            data: {
              token: newRefreshToken,
              userId: payload.userId,
              expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            },
          }),
        ]);

        success = true;
      } catch (err) {
        if (err.code === "P2002" && err.meta?.target?.includes("token")) {
          attempts++;
          console.log(
            `Token collision detected, retrying (${attempts}/${maxAttempts})...`
          );
        } else {
          throw err;
        }
      }
    }

    if (!success) {
      return res.status(500).json({ error: "Failed to generate unique token" });
    }

    // Set new cookies
    setCookies(res, newRefreshToken);

    // Remove sensitive data
    delete user.isActive;

    res.json({
      user,
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    });
  } catch (error) {
    console.error("Refresh token error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

// Get user details
const getUser = async (req, res) => {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },

      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        avatar: true,
        bio: true,
        createdAt: true,
        completedProjects: true,
        rating: true,
        skills: true,
        reviewsReceived: {
          include: {
            client: {
              select: {
                id: true,
                avatar: true,
                name: true,
              },
            },
            gig: {
              select: {
                title: true,
              },
            },
          },
        },
      },
    });

    if (!user) {
      return res.status(401).json({ error: "User not found" });
    }

    res.json({ user });
  } catch (error) {
    console.error("Get current user error: ", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

const updateUserProfile = async (req, res) => {
  try {
    const { name, email, role, bio, avatar } = req.body;

    if (!req.body) {
      return res.status(400).json({ error: "Request body is missing" });
    }

    // Checking if user exists
    const existingUser = await prisma.user.findUnique({
      where: { id: req.userId },
    });

    if (!existingUser) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    let imageUrl = existingUser.avatar;
    if (avatar) {
      try {
        const buffer = base64ToBuffer(avatar);
        imageUrl = await uploadImage(buffer, "fiverr_clone_avatar");
      } catch (error) {
        console.error("Avatar upload error:", error);
        return res.status(400).json({ error: "Failed to upload the avatar" });
      }
    }

    const updatedUserInfo = await prisma.user.update({
      where: { id: existingUser.id },
      data: {
        name,
        email,
        role,
        bio,
        avatar: imageUrl,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        avatar: true,
        bio: true,
        createdAt: true,
        updatedAt: true,
        memberSince: true,
        rating: true,
        completedProjects: true,
        reviewsReceived: true,
        skills: true,
      },
    });

    res.status(200).json({ updatedUserInfo });
  } catch (error) {
    console.error("Updating user error: ", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

export { register, login, getUser, logout, refreshToken, updateUserProfile };
