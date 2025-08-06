import prisma from "../db/prisma.js";

// Helper function to calculate delivery date
const calculateDeliveryDate = (deliveryTime) => {
  if (deliveryTime <= 0 || deliveryTime > 90) {
    throw new Error("Delivery time must be between 1-90 days");
  }

  const deliveryDate = new Date();
  deliveryDate.setDate(deliveryDate.getDate() + deliveryTime);
  return deliveryDate;
};

// Create a new order
const createOrder = async (req, res) => {
  try {
    const { gigId, packageId, requirements, customDeliveryTime } = req.body;
    const clientId = req.userId;

    // Validate required fields
    if (!gigId || !packageId || !requirements) {
      return res.status(400).json({
        error: "Gig ID, package ID, and requirements are required",
      });
    }

    // Check if user is a client
    const user = await prisma.user.findUnique({
      where: { id: clientId },
      select: { role: true },
    });

    if (user.role !== "client") {
      return res.status(403).json({
        error: "Only clients can place orders",
      });
    }

    // Get gig and package details
    const gig = await prisma.gig.findUnique({
      where: { id: gigId },
      include: {
        packages: {
          where: { id: packageId },
        },
        freelancer: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    if (!gig) {
      return res.status(404).json({ error: "Gig not found" });
    }

    if (gig.packages.length === 0) {
      return res.status(404).json({ error: "Package not found" });
    }

    const selectedPackage = gig.packages[0];

    // Check if client is trying to order their own gig
    if (gig.freelancerId === clientId) {
      return res.status(400).json({
        error: "You cannot order your own gig",
      });
    }

    // Calculate delivery date
    const deliveryTime = customDeliveryTime || selectedPackage.deliveryTime;
    const deliveryDate = calculateDeliveryDate(deliveryTime);

    // Create order
    const order = await prisma.order.create({
      data: {
        gigId,
        clientId,
        freelancerId: gig.freelancerId,
        totalAmount: selectedPackage.price,
        requirements,
        deliveryDate,
        status: "pending",
      },
      include: {
        gig: {
          select: {
            id: true,
            title: true,
            images: true,
          },
        },
        client: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        freelancer: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    // TODO: Future Stripe integration
    // const paymentIntent = await stripe.paymentIntents.create({
    //   amount: Math.round(selectedPackage.price * 100), // Convert to cents
    //   currency: 'usd',
    //   customer: stripeCustomerId,
    //   metadata: {
    //     orderId: order.id,
    //     gigId: gigId,
    //     clientId: clientId,
    //   },
    // });

    res.status(201).json({
      order,
      message: "Order created successfully",
      // Future: clientSecret: paymentIntent.client_secret
    });
  } catch (error) {
    console.error("Create order error:", error);
    res.status(500).json({ error: "Failed to create order" });
  }
};

// Get all orders (admin functionality or with filters)
const getAllOrders = async (req, res) => {
  try {
    const {
      status,
      clientId,
      freelancerId,
      page = 1,
      limit = 10,
      sortBy = "newest",
    } = req.query;

    const offset = (parseInt(page) - 1) * parseInt(limit);

    const where = {};
    if (status) where.status = status;
    if (clientId) where.clientId = clientId;
    if (freelancerId) where.freelancerId = freelancerId;

    const orderBy = {};
    if (sortBy === "newest") orderBy.createdAt = "desc";
    if (sortBy === "oldest") orderBy.createdAt = "asc";
    if (sortBy === "amount_high") orderBy.totalAmount = "desc";
    if (sortBy === "amount_low") orderBy.totalAmount = "asc";
    if (sortBy === "delivery_soon") orderBy.deliveryDate = "asc";

    const orders = await prisma.order.findMany({
      where,
      include: {
        gig: {
          select: {
            id: true,
            title: true,
            images: true,
            category: true,
          },
        },
        client: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
          },
        },
        freelancer: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
          },
        },
      },
      orderBy,
      skip: offset,
      take: parseInt(limit),
    });

    const totalOrders = await prisma.order.count({ where });

    res.json({
      orders,
      pagination: {
        currentPage: parseInt(page),
        totalPages: Math.ceil(totalOrders / parseInt(limit)),
        totalOrders,
        limit: parseInt(limit),
      },
    });
  } catch (error) {
    console.error("Get all orders error:", error);
    res.status(500).json({ error: "Failed to fetch orders" });
  }
};

// Get single order by ID
const getOrderById = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userId;

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        gig: {
          select: {
            id: true,
            title: true,
            description: true,
            images: true,
            category: true,
            packages: true,
          },
        },
        client: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
          },
        },
        freelancer: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
            rating: true,
          },
        },
        messages: {
          include: {
            sender: {
              select: {
                id: true,
                name: true,
                avatar: true,
              },
            },
          },
          orderBy: { timestamp: "asc" },
        },
        review: {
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

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    // Check if user has access to this order
    if (order.clientId !== userId && order.freelancerId !== userId) {
      return res.status(403).json({
        error: "You can only access your own orders",
      });
    }

    res.json({ order });
  } catch (error) {
    console.error("Get order by ID error:", error);
    res.status(500).json({ error: "Failed to fetch order" });
  }
};

// Get orders for current user (both as client and freelancer)
const getMyOrders = async (req, res) => {
  try {
    const userId = req.userId;
    const {
      role = "all", // "client", "freelancer", or "all"
      status,
      page = 1,
      limit = 10,
    } = req.query;

    const offset = (parseInt(page) - 1) * parseInt(limit);

    let where = {};

    if (role === "client") {
      where.clientId = userId;
    } else if (role === "freelancer") {
      where.freelancerId = userId;
    } else {
      where.OR = [{ clientId: userId }, { freelancerId: userId }];
    }

    if (status) where.status = status;

    const orders = await prisma.order.findMany({
      where,
      include: {
        gig: {
          select: {
            id: true,
            title: true,
            images: true,
            category: true,
          },
        },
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
      },
      orderBy: { createdAt: "desc" },
      skip: offset,
      take: parseInt(limit),
    });

    const totalOrders = await prisma.order.count({ where });

    // Get order statistics
    const stats = await prisma.order.groupBy({
      by: ["status"],
      where:
        role === "client"
          ? { clientId: userId }
          : role === "freelancer"
          ? { freelancerId: userId }
          : {
              OR: [{ clientId: userId }, { freelancerId: userId }],
            },
      _count: {
        status: true,
      },
    });

    const orderStats = {
      pending: 0,
      in_progress: 0,
      delivered: 0,
      completed: 0,
      cancelled: 0,
    };

    stats.forEach((stat) => {
      orderStats[stat.status] = stat._count.status;
    });

    res.json({
      orders,
      pagination: {
        currentPage: parseInt(page),
        totalPages: Math.ceil(totalOrders / parseInt(limit)),
        totalOrders,
        limit: parseInt(limit),
      },
      stats: orderStats,
    });
  } catch (error) {
    console.error("Get my orders error:", error);
    res.status(500).json({ error: "Failed to fetch your orders" });
  }
};

// Update order status
const updateOrderStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const userId = req.userId;

    const validStatuses = [
      "pending",
      "in_progress",
      "delivered",
      "completed",
      "cancelled",
    ];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        error:
          "Invalid status. Valid statuses are: " + validStatuses.join(", "),
      });
    }

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        freelancer: true,
        client: true,
      },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    // Check authorization based on status change
    if (status === "in_progress" || status === "delivered") {
      // Only freelancer can mark as in_progress or delivered
      if (order.freelancerId !== userId) {
        return res.status(403).json({
          error: "Only the freelancer can update order to this status",
        });
      }
    } else if (status === "completed") {
      // Only client can mark as completed
      if (order.clientId !== userId) {
        return res.status(403).json({
          error: "Only the client can mark order as completed",
        });
      }
    } else if (status === "cancelled") {
      // Both client and freelancer can cancel
      if (order.clientId !== userId && order.freelancerId !== userId) {
        return res.status(403).json({
          error: "You can only cancel your own orders",
        });
      }
    }

    if (status === "completed" && order.status !== "completed") {
      await prisma.user.update({
        where: { id: order.freelancerId },
        data: {
          completedProjects: {
            increment: 1,
          },
        },
      });
    }

    const updatedOrder = await prisma.order.update({
      where: { id },
      data: {
        status,
        updatedAt: new Date(),
      },
      include: {
        gig: {
          select: {
            id: true,
            title: true,
            images: true,
          },
        },
        client: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
          },
        },
        freelancer: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
          },
        },
      },
    });

    res.json({
      order: updatedOrder,
      message: `Order status updated to ${status}`,
    });
  } catch (error) {
    console.error("Update order status error:", error);
    res.status(500).json({ error: "Failed to update order status" });
  }
};

// Cancel order
const cancelOrder = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    const userId = req.userId;

    const order = await prisma.order.findUnique({
      where: { id },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    // Check if user has permission to cancel
    if (order.clientId !== userId && order.freelancerId !== userId) {
      return res.status(403).json({
        error: "You can only cancel your own orders",
      });
    }

    // Check if order can be cancelled
    if (order.status === "completed" || order.status === "cancelled") {
      return res.status(400).json({
        error: "Cannot cancel completed or already cancelled orders",
      });
    }

    const updatedOrder = await prisma.order.update({
      where: { id },
      data: {
        status: "cancelled",
        // TODO: Add cancellation reason field to schema if needed
        updatedAt: new Date(),
      },
      include: {
        gig: {
          select: {
            id: true,
            title: true,
          },
        },
        client: {
          select: {
            id: true,
            name: true,
          },
        },
        freelancer: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    // TODO: Future Stripe refund integration
    // if (order.paymentIntentId) {
    //   await stripe.refunds.create({
    //     payment_intent: order.paymentIntentId,
    //     reason: 'requested_by_customer',
    //   });
    // }

    res.json({
      order: updatedOrder,
      message: "Order cancelled successfully",
    });
  } catch (error) {
    console.error("Cancel order error:", error);
    res.status(500).json({ error: "Failed to cancel order" });
  }
};

// Extend delivery date
const extendDeliveryDate = async (req, res) => {
  try {
    const { id } = req.params;
    const { additionalDays, reason } = req.body;
    const userId = req.userId;

    if (!additionalDays || additionalDays < 1) {
      return res.status(400).json({
        error: "Additional days must be a positive number",
      });
    }

    const order = await prisma.order.findUnique({
      where: { id },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    // Only freelancer can extend delivery date
    if (order.freelancerId !== userId) {
      return res.status(403).json({
        error: "Only the freelancer can extend delivery date",
      });
    }

    // Can only extend if order is in progress
    if (order.status !== "in_progress") {
      return res.status(400).json({
        error: "Can only extend delivery date for orders in progress",
      });
    }

    const newDeliveryDate = new Date(order.deliveryDate);
    newDeliveryDate.setDate(
      newDeliveryDate.getDate() + parseInt(additionalDays)
    );

    const updatedOrder = await prisma.order.update({
      where: { id },
      data: {
        deliveryDate: newDeliveryDate,
        updatedAt: new Date(),
      },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    res.json({
      order: updatedOrder,
      message: `Delivery date extended by ${additionalDays} days`,
    });
  } catch (error) {
    console.error("Extend delivery date error:", error);
    res.status(500).json({ error: "Failed to extend delivery date" });
  }
};

// Get order analytics/dashboard data
const getOrderAnalytics = async (req, res) => {
  try {
    const userId = req.userId;
    const { role, period = "month" } = req.query; // week, month, year

    let dateFilter = {};
    const now = new Date();

    if (period === "week") {
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      dateFilter = { gte: weekAgo };
    } else if (period === "month") {
      const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      dateFilter = { gte: monthAgo };
    } else if (period === "year") {
      const yearAgo = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
      dateFilter = { gte: yearAgo };
    }

    const baseWhere = {
      createdAt: dateFilter,
      ...(role === "client" ? { clientId: userId } : { freelancerId: userId }),
    };

    // Total orders and revenue
    const totalStats = await prisma.order.aggregate({
      where: baseWhere,
      _count: { id: true },
      _sum: { totalAmount: true },
      _avg: { totalAmount: true },
    });

    // Orders by status
    const statusStats = await prisma.order.groupBy({
      by: ["status"],
      where: baseWhere,
      _count: { status: true },
      _sum: { totalAmount: true },
    });

    // Recent orders
    const recentOrders = await prisma.order.findMany({
      where: baseWhere,
      include: {
        gig: { select: { title: true } },
        client: { select: { name: true } },
        freelancer: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 5,
    });

    res.json({
      period,
      totalOrders: totalStats._count.id || 0,
      totalRevenue: totalStats._sum.totalAmount || 0,
      averageOrderValue: totalStats._avg.totalAmount || 0,
      statusBreakdown: statusStats,
      recentOrders,
    });
  } catch (error) {
    console.error("Get order analytics error:", error);
    res.status(500).json({ error: "Failed to fetch order analytics" });
  }
};

// Future: Webhook handler for Stripe payment confirmation
const handlePaymentWebhook = async (req, res) => {
  try {
    // TODO: Implement Stripe webhook handling
    // const sig = req.headers['stripe-signature'];
    // const event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);

    // if (event.type === 'payment_intent.succeeded') {
    //   const paymentIntent = event.data.object;
    //   const orderId = paymentIntent.metadata.orderId;
    //
    //   await prisma.order.update({
    //     where: { id: orderId },
    //     data: {
    //       status: 'in_progress',
    //       paymentIntentId: paymentIntent.id
    //     }
    //   });
    // }

    res.json({ received: true });
  } catch (error) {
    console.error("Payment webhook error:", error);
    res.status(400).json({ error: "Webhook handling failed" });
  }
};

export {
  createOrder,
  getAllOrders,
  getOrderById,
  getMyOrders,
  updateOrderStatus,
  cancelOrder,
  extendDeliveryDate,
  getOrderAnalytics,
  handlePaymentWebhook,
};
