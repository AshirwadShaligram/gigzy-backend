import prisma from "../db/prisma.js";

// Create a new review
const createReview = async (req, res) => {
  try {
    const { orderId, rating, comment } = req.body;
    const clientId = req.userId;

    // Validate required fields
    if (!orderId || !rating || rating < 1 || rating > 5) {
      return res.status(400).json({
        error: "Order ID and valid rating (1-5) are required",
      });
    }

    // Check if order exists and belongs to the client
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        gig: true,
        review: true,
      },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    // Verify the client owns this order
    if (order.clientId !== clientId) {
      return res.status(403).json({
        error: "You can only review orders you placed",
      });
    }

    // Check if order is completed
    if (order.status !== "completed") {
      return res.status(400).json({
        error: "You can only review completed orders",
      });
    }

    // Check if review already exists
    if (order.review) {
      return res.status(400).json({
        error: "You have already reviewed this order",
      });
    }

    // Create the review
    const review = await prisma.review.create({
      data: {
        rating: parseInt(rating),
        comment: comment || "",
        orderId,
        clientId,
        freelancerId: order.freelancerId,
        gigId: order.gigId,
      },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            avatar: true,
          },
        },
        gig: {
          select: {
            id: true,
            title: true,
          },
        },
      },
    });

    // Update gig rating (calculate average rating)
    const gigReviews = await prisma.review.findMany({
      where: { gigId: order.gigId },
    });

    const averageRating =
      gigReviews.reduce((sum, review) => sum + review.rating, 0) /
      gigReviews.length;

    await prisma.gig.update({
      where: { id: order.gigId },
      data: { rating: averageRating },
    });

    // Update freelancer rating (calculate average rating from all their gig reviews)
    const freelancerGigs = await prisma.gig.findMany({
      where: { freelancerId: order.freelancerId },
      select: { id: true },
    });

    const gigIds = freelancerGigs.map((gig) => gig.id);

    const allFreelancerReviews = await prisma.review.findMany({
      where: { gigId: { in: gigIds } },
    });

    if (allFreelancerReviews.length > 0) {
      const freelancerAverageRating =
        allFreelancerReviews.reduce((sum, review) => sum + review.rating, 0) /
        allFreelancerReviews.length;

      await prisma.user.update({
        where: { id: order.freelancerId },
        data: { rating: freelancerAverageRating },
      });
    }

    res.status(201).json({
      review,
      message: "Review created successfully",
    });
  } catch (error) {
    console.error("Create review error:", error);
    res.status(500).json({ error: "Failed to create review" });
  }
};

// Get reviews for a specific gig
const getGigReviews = async (req, res) => {
  try {
    const { gigId } = req.params;
    const { page = 1, limit = 10, sortBy = "newest" } = req.query;

    const offset = (parseInt(page) - 1) * parseInt(limit);

    const orderBy = {};
    if (sortBy === "newest") orderBy.createdAt = "desc";
    if (sortBy === "oldest") orderBy.createdAt = "asc";
    if (sortBy === "rating_high") orderBy.rating = "desc";
    if (sortBy === "rating_low") orderBy.rating = "asc";

    const reviews = await prisma.review.findMany({
      where: { gigId },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            avatar: true,
          },
        },
      },
      orderBy,
      skip: offset,
      take: parseInt(limit),
    });

    const totalReviews = await prisma.review.count({
      where: { gigId },
    });

    // Calculate rating distribution
    const ratingDistribution = await prisma.review.groupBy({
      by: ["rating"],
      where: { gigId },
      _count: {
        rating: true,
      },
    });

    const ratingStats = {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
    };

    ratingDistribution.forEach((item) => {
      ratingStats[item.rating] = item._count.rating;
    });

    res.json({
      reviews,
      pagination: {
        currentPage: parseInt(page),
        totalPages: Math.ceil(totalReviews / parseInt(limit)),
        totalReviews,
        limit: parseInt(limit),
      },
      ratingStats,
    });
  } catch (error) {
    console.error("Get gig reviews error:", error);
    res.status(500).json({ error: "Failed to fetch reviews" });
  }
};

// Get reviews by a specific client
const getClientReviews = async (req, res) => {
  try {
    const { clientId } = req.params;
    const { page = 1, limit = 10 } = req.query;

    const offset = (parseInt(page) - 1) * parseInt(limit);

    const reviews = await prisma.review.findMany({
      where: { clientId },
      include: {
        gig: {
          select: {
            id: true,
            title: true,
            images: true,
          },
        },
        freelancer: {
          select: {
            id: true,
            name: true,
            avatar: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: offset,
      take: parseInt(limit),
    });

    const totalReviews = await prisma.review.count({
      where: { clientId },
    });

    res.json({
      reviews,
      pagination: {
        currentPage: parseInt(page),
        totalPages: Math.ceil(totalReviews / parseInt(limit)),
        totalReviews,
        limit: parseInt(limit),
      },
    });
  } catch (error) {
    console.error("Get client reviews error:", error);
    res.status(500).json({ error: "Failed to fetch client reviews" });
  }
};

// Get reviews for a freelancer (across all their gigs)
const getFreelancerReviews = async (req, res) => {
  try {
    const { freelancerId } = req.params;
    const { page = 1, limit = 10 } = req.query;

    const offset = (parseInt(page) - 1) * parseInt(limit);

    const reviews = await prisma.review.findMany({
      where: { freelancerId },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            avatar: true,
          },
        },
        gig: {
          select: {
            id: true,
            title: true,
            images: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: offset,
      take: parseInt(limit),
    });

    const totalReviews = await prisma.review.count({
      where: { freelancerId },
    });

    // Calculate rating distribution for the freelancer
    const ratingDistribution = await prisma.review.groupBy({
      by: ["rating"],
      where: { freelancerId },
      _count: {
        rating: true,
      },
    });

    const ratingStats = {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
    };

    ratingDistribution.forEach((item) => {
      ratingStats[item.rating] = item._count.rating;
    });

    res.json({
      reviews,
      pagination: {
        currentPage: parseInt(page),
        totalPages: Math.ceil(totalReviews / parseInt(limit)),
        totalReviews,
        limit: parseInt(limit),
      },
      ratingStats,
    });
  } catch (error) {
    console.error("Get freelancer reviews error:", error);
    res.status(500).json({ error: "Failed to fetch freelancer reviews" });
  }
};

// Get current user's reviews (reviews they've given)
const getMyReviews = async (req, res) => {
  try {
    const clientId = req.userId;
    const { page = 1, limit = 10 } = req.query;

    const offset = (parseInt(page) - 1) * parseInt(limit);

    const reviews = await prisma.review.findMany({
      where: { clientId },
      include: {
        gig: {
          select: {
            id: true,
            title: true,
            images: true,
          },
        },
        freelancer: {
          select: {
            id: true,
            name: true,
            avatar: true,
          },
        },
        order: {
          select: {
            id: true,
            status: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: offset,
      take: parseInt(limit),
    });

    const totalReviews = await prisma.review.count({
      where: { clientId },
    });

    res.json({
      reviews,
      pagination: {
        currentPage: parseInt(page),
        totalPages: Math.ceil(totalReviews / parseInt(limit)),
        totalReviews,
        limit: parseInt(limit),
      },
    });
  } catch (error) {
    console.error("Get my reviews error:", error);
    res.status(500).json({ error: "Failed to fetch your reviews" });
  }
};

// Update a review
const updateReview = async (req, res) => {
  try {
    const { id } = req.params;
    const { rating, comment } = req.body;
    const clientId = req.userId;

    // Validate rating if provided
    if (rating && (rating < 1 || rating > 5)) {
      return res.status(400).json({
        error: "Rating must be between 1 and 5",
      });
    }

    const existingReview = await prisma.review.findUnique({
      where: { id },
      include: { order: true },
    });

    if (!existingReview) {
      return res.status(404).json({ error: "Review not found" });
    }

    // Check if user owns this review
    if (existingReview.clientId !== clientId) {
      return res.status(403).json({
        error: "You can only update your own reviews",
      });
    }

    const updateData = {};
    if (rating !== undefined) updateData.rating = parseInt(rating);
    if (comment !== undefined) updateData.comment = comment;

    const updatedReview = await prisma.review.update({
      where: { id },
      data: updateData,
      include: {
        client: {
          select: {
            id: true,
            name: true,
            avatar: true,
          },
        },
        gig: {
          select: {
            id: true,
            title: true,
          },
        },
      },
    });

    // If rating was updated, recalculate gig and freelancer ratings
    if (rating !== undefined) {
      // Update gig rating
      const gigReviews = await prisma.review.findMany({
        where: { gigId: existingReview.gigId },
      });

      const averageRating =
        gigReviews.reduce((sum, review) => sum + review.rating, 0) /
        gigReviews.length;

      await prisma.gig.update({
        where: { id: existingReview.gigId },
        data: { rating: averageRating },
      });

      // Update freelancer rating
      const freelancerGigs = await prisma.gig.findMany({
        where: { freelancerId: existingReview.freelancerId },
        select: { id: true },
      });

      const gigIds = freelancerGigs.map((gig) => gig.id);

      const allFreelancerReviews = await prisma.review.findMany({
        where: { gigId: { in: gigIds } },
      });

      if (allFreelancerReviews.length > 0) {
        const freelancerAverageRating =
          allFreelancerReviews.reduce((sum, review) => sum + review.rating, 0) /
          allFreelancerReviews.length;

        await prisma.user.update({
          where: { id: existingReview.freelancerId },
          data: { rating: freelancerAverageRating },
        });
      }
    }

    res.json({
      review: updatedReview,
      message: "Review updated successfully",
    });
  } catch (error) {
    console.error("Update review error:", error);
    res.status(500).json({ error: "Failed to update review" });
  }
};

// Delete a review
const deleteReview = async (req, res) => {
  try {
    const { id } = req.params;
    const clientId = req.userId;

    const existingReview = await prisma.review.findUnique({
      where: { id },
    });

    if (!existingReview) {
      return res.status(404).json({ error: "Review not found" });
    }

    // Check if user owns this review
    if (existingReview.clientId !== clientId) {
      return res.status(403).json({
        error: "You can only delete your own reviews",
      });
    }

    await prisma.review.delete({
      where: { id },
    });

    // Recalculate gig rating after deletion
    const gigReviews = await prisma.review.findMany({
      where: { gigId: existingReview.gigId },
    });

    const averageRating =
      gigReviews.length > 0
        ? gigReviews.reduce((sum, review) => sum + review.rating, 0) /
          gigReviews.length
        : 0.0;

    await prisma.gig.update({
      where: { id: existingReview.gigId },
      data: { rating: averageRating },
    });

    // Recalculate freelancer rating after deletion
    const freelancerGigs = await prisma.gig.findMany({
      where: { freelancerId: existingReview.freelancerId },
      select: { id: true },
    });

    const gigIds = freelancerGigs.map((gig) => gig.id);

    const allFreelancerReviews = await prisma.review.findMany({
      where: { gigId: { in: gigIds } },
    });

    const freelancerAverageRating =
      allFreelancerReviews.length > 0
        ? allFreelancerReviews.reduce((sum, review) => sum + review.rating, 0) /
          allFreelancerReviews.length
        : 0.0;

    await prisma.user.update({
      where: { id: existingReview.freelancerId },
      data: { rating: freelancerAverageRating },
    });

    res.json({ message: "Review deleted successfully" });
  } catch (error) {
    console.error("Delete review error:", error);
    res.status(500).json({ error: "Failed to delete review" });
  }
};

// Get single review by ID
const getReviewById = async (req, res) => {
  try {
    const { id } = req.params;

    const review = await prisma.review.findUnique({
      where: { id },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            avatar: true,
          },
        },
        freelancer: {
          select: {
            id: true,
            name: true,
            avatar: true,
          },
        },
        gig: {
          select: {
            id: true,
            title: true,
            images: true,
          },
        },
        order: {
          select: {
            id: true,
            status: true,
          },
        },
      },
    });

    if (!review) {
      return res.status(404).json({ error: "Review not found" });
    }

    res.json({ review });
  } catch (error) {
    console.error("Get review by ID error:", error);
    res.status(500).json({ error: "Failed to fetch review" });
  }
};

export {
  createReview,
  getGigReviews,
  getClientReviews,
  getFreelancerReviews,
  getMyReviews,
  updateReview,
  deleteReview,
  getReviewById,
};
