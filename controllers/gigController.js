import prisma from "../db/prisma.js";
import { deleteImage, uploadImage } from "../middleware/cloudinary.js";

// Helper function to convert base64 to buffer
const base64ToBuffer = (base64String) => {
  const base64Data = base64String.replace(/^data:image\/[a-z]+;base64,/, "");
  return Buffer.from(base64Data, "base64");
};

// Create a new gig
const createGig = async (req, res) => {
  try {
    const {
      title,
      description,
      category,
      price,
      deliveryTime,
      tags,
      images,
      packages,
    } = req.body;

    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: {
        role: true,
      },
    });

    if (user.role === "client") {
      return res.status(401).json({ error: "Only freelancers can post Gig" });
    }

    // Validate required fields
    if (!title || !description || !category || !packages || !tags || !images) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    if (!packages || !Array.isArray(packages) || packages.length === 0) {
      return res
        .status(400)
        .json({ error: "At least one package is required" });
    }

    const validPackages = packages.filter(
      (pkg) => pkg.price && pkg.deliveryTime && pkg.description
    );

    if (validPackages.length === 0) {
      return res
        .status(400)
        .json({ error: "At least one package must be complete" });
    }

    // Handle image uploads
    let imageUrls = [];
    if (images && Array.isArray(images) && images.length > 0) {
      try {
        imageUrls = await Promise.all(
          images.map(async (base64Image) => {
            const buffer = base64ToBuffer(base64Image);
            return await uploadImage(buffer, "gigs");
          })
        );
      } catch (uploadError) {
        console.error("Image upload error:", uploadError);
        return res.status(400).json({ error: "Failed to upload images" });
      }
    }

    // Create gig with packages
    const gig = await prisma.gig.create({
      data: {
        title,
        description,
        category,
        tags: Array.isArray(tags)
          ? tags
          : tags
          ? tags.split(",").map((tag) => tag.trim())
          : [],
        freelancerId: req.userId,
        images: imageUrls,
        packages: {
          create: validPackages.map((pkg) => ({
            name: pkg.name,
            description: pkg.description,
            price: parseFloat(pkg.price),
            deliveryTime: parseInt(pkg.deliveryTime),
            features: Array.isArray(pkg.features) ? pkg.features : [],
          })),
        },
      },
      include: {
        packages: true,
        freelancer: {
          select: {
            id: true,
            name: true,
            email: true,
            bio: true,
          },
        },
      },
    });

    res.status(201).json({ gig });
  } catch (e) {
    console.error("Create gig error", e);
    res.status(500).json({ error: "Failed to create gig" });
  }
};

// Get all gigs (Actual)
const getAllGigs = async (req, res) => {
  try {
    const { category, minPrice, maxPrice, sortBy, search, limit } = req.query;

    const where = {};

    // Category filter
    if (category) {
      where.category = category;
    }

    if (minPrice || maxPrice) {
      where.packages = {
        some: {
          price: {},
        },
      };
      if (minPrice) {
        where.packages.some.price.gte = parseFloat(minPrice);
      }
      if (maxPrice) {
        where.packages.some.price.lte = parseFloat(maxPrice);
      }
    }

    // Search filter
    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { tags: { hasSome: [search] } },
      ];
    }

    let orderBy = {};

    if (sortBy === "price_asc") {
      orderBy = { createdAt: "desc" };
    } else if (sortBy === "price_desc") {
      orderBy = { createdAt: "desc" };
    } else if (sortBy === "newest") {
      orderBy = { createdAt: "desc" };
    } else if (sortBy === "rating") {
      orderBy = { rating: "desc" };
    } else {
      // Default sorting
      orderBy = { createdAt: "desc" };
    }

    const queryOptions = {
      where,
      orderBy,
      include: {
        packages: {
          orderBy: {
            price: "asc",
          },
        },
        freelancer: {
          select: {
            id: true,
            name: true,
            email: true,
            bio: true,
            avatar: true,
          },
        },
      },
    };

    if (limit) {
      queryOptions.take = parseInt(limit);
    }

    let gigs = await prisma.gig.findMany(queryOptions);

    if (sortBy === "price_asc" || sortBy === "price_desc") {
      gigs = gigs.sort((a, b) => {
        const priceA = a.packages?.[0]?.price || 0;
        const priceB = b.packages?.[0]?.price || 0;

        if (sortBy === "price_asc") {
          return priceA - priceB;
        } else {
          return priceB - priceA;
        }
      });
    }

    res.json({
      gigs,
      count: gigs.length,
      query: req.query,
    });
  } catch (e) {
    console.error("❌ Get all gigs error:", e);
    console.error("❌ Error stack:", e.stack);
    res.status(500).json({
      error: "Failed to fetch gigs",
      details: process.env.NODE_ENV === "development" ? e.message : undefined,
    });
  }
};

// Get single gig by ID
const getGigById = async (req, res) => {
  try {
    const { id } = req.params;

    const gig = await prisma.gig.findUnique({
      where: { id },
      include: {
        packages: true,
        freelancer: {
          select: {
            id: true,
            name: true,
            bio: true,
            avatar: true,
            rating: true,
            memberSince: true,
          },
        },
        gigReviews: {
          include: {
            client: {
              select: {
                id: true,
                name: true,
                avatar: true,
              },
            },
          },
        },
      },
    });

    if (!gig) {
      return res.status(404).json({ error: "Gig not found" });
    }
    res.json({ gig });
  } catch (error) {
    console.error("Get gig by ID error:", error);
    res.status(500).json({ error: "Failed to fetch gig" });
  }
};

// Get gigs by user ID
const getGigsByUser = async (req, res) => {
  try {
    const { userId } = req.params;

    const gigs = await prisma.gig.findMany({
      where: { freelancerId: userId },
      include: {
        packages: true,
        freelancer: {
          select: {
            id: true,
            name: true,
            avatar: true,
            rating: true,
          },
        },
        gigReviews: {
          select: {
            id: true,
            comment: true,
            rating: true,
            order: true,
          },
        },
      },
    });

    res.json({ gigs });
  } catch (e) {
    console.error("Get gigs by user error:", e);
    res.status(500).json({ error: "Failed to fetch user gigs" });
  }
};

// Get current user's gigs
const getMyGigs = async (req, res) => {
  try {
    const userId = req.userId;

    const gigs = await prisma.gig.findMany({
      where: { freelancerId: userId },
      include: {
        packages: true,
        freelancer: {
          select: {
            id: true,
            name: true,
            avatar: true,
            rating: true,
          },
        },
      },
    });

    res.json({ gigs });
  } catch (e) {
    console.error("Get my gigs error:", e);
    res.status(500).json({ error: "Failed to fetch your gigs" });
  }
};

// Update gig
const updateGig = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      title,
      description,
      category,
      price,
      deliveryTime,
      tags,
      images,
      packages,
      imagesToDelete,
    } = req.body;

    const existingGig = await prisma.gig.findUnique({
      where: { id },
      include: { packages: true },
    });

    if (!existingGig) {
      return res.status(404).json({ error: "Gig not found" });
    }

    // Check if user owns this gig
    if (existingGig.freelancerId !== req.userId) {
      return res
        .status(403)
        .json({ error: "You can only update your own gigs" });
    }

    let updatedImages = [...existingGig.images];
    if (imagesToDelete) {
      const imagesToDeleteArray = Array.isArray(imagesToDelete)
        ? imagesToDelete
        : JSON.parse(imagesToDelete);
      await Promise.all(
        imagesToDeleteArray.map((imageUrl) => deleteImage(imageUrl))
      );
      updatedImages = updatedImages.filter(
        (img) => !imagesToDeleteArray.includes(img)
      );
    }

    if (images && Array.isArray(images) && images.length > 0) {
      try {
        const newImageUrls = await Promise.all(
          images.map(async (base64Image) => {
            const buffer = base64ToBuffer(base64Image);
            return await uploadImage(buffer, "gigs");
          })
        );
        updatedImages = [...updatedImages, ...newImageUrls];
      } catch (uploadError) {
        console.error("Image upload error:", uploadError);
        return res.status(400).json({ error: "Failed to upload new images" });
      }
    }

    const updateData = {
      title: title || existingGig.title,
      description: description || existingGig.description,
      category: category || existingGig.category,
      price: price ? parseFloat(price) : existingGig.price,
      deliveryTime: deliveryTime
        ? parseInt(deliveryTime)
        : existingGig.deliveryTime,
      tags: tags
        ? Array.isArray(tags)
          ? tags
          : tags.split(",").map((tag) => tag.trim())
        : existingGig.tags,
      images: updatedImages,
    };

    if (packages && Array.isArray(packages)) {
      await prisma.gigPackage.deleteMany({
        where: { gigId: id },
      });

      const validPackages = packages.filter(
        (pkg) => pkg.price && pkg.deliveryTime && pkg.description
      );

      updateData.packages = {
        create: validPackages.map((pkg) => ({
          name: pkg.name,
          description: pkg.description,
          price: parseFloat(pkg.price),
          deliveryTime: parseInt(pkg.deliveryTime),
          features: Array.isArray(pkg.features) ? pkg.features : [],
        })),
      };
    }

    const updatedGig = await prisma.gig.update({
      where: { id },
      data: updateData,
      include: {
        packages: true,
        freelancer: {
          select: {
            id: true,
            name: true,
            email: true,
            bio: true,
          },
        },
      },
    });

    res.json({ gig: updatedGig });
  } catch (error) {
    console.error("Update gig error:", error);
    res.status(500).json({ error: "Failed to update gig" });
  }
};

// Delete gig
const deleteGig = async (req, res) => {
  try {
    const { id } = req.params;
    const gig = await prisma.gig.findUnique({ where: { id } });

    if (!gig) {
      return res.status(404).json({ error: "Gig not found" });
    }

    if (gig.freelancerId !== req.userId) {
      return res
        .status(403)
        .json({ error: "You can only delete your own gigs" });
    }

    await Promise.all(gig.images.map((imageUrl) => deleteImage(imageUrl)));

    await prisma.gig.delete({ where: { id } });

    res.json({ message: "Gig deleted successfully" });
  } catch (e) {
    console.error("Delete gig error:", e);
    res.status(500).json({ error: "Failed to delete gig" });
  }
};

export {
  createGig,
  getAllGigs,
  getGigById,
  getGigsByUser,
  getMyGigs,
  updateGig,
  deleteGig,
};
