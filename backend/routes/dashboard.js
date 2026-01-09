import express from "express";
import Post from "../models/Post.js";

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    // Total posts
    const totalPosts = await Post.countDocuments();

    // Total reactions (sum of all reaction types across all posts)
    const totalReactionsResult = await Post.aggregate([
      {
        $project: {
          totalReactions: {
            $sum: [
              "$reactions.heart",
              "$reactions.smile",
              "$reactions.sad",
              "$reactions.fire",
            ],
          },
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$totalReactions" },
        },
      },
    ]);
    const totalReactions = totalReactionsResult[0]?.total || 0;

    // Total comments
    const totalCommentsResult = await Post.aggregate([
      { $project: { commentCount: { $size: "$comments" } } },
      { $group: { _id: null, total: { $sum: "$commentCount" } } },
    ]);
    const totalComments = totalCommentsResult[0]?.total || 0;

    // Posts by room with total reactions per room
    const postsByRoom = await Post.aggregate([
      {
        $project: {
          room: 1,
          totalReactions: {
            $sum: [
              "$reactions.heart",
              "$reactions.smile",
              "$reactions.sad",
              "$reactions.fire",
            ],
          },
        },
      },
      {
        $group: {
          _id: "$room",
          count: { $sum: 1 },
          reactions: { $sum: "$totalReactions" },
        },
      },
      { $sort: { count: -1 } },
    ]);

    res.json({
      totalPosts,
      totalReactions,
      totalComments,
      postsByRoom,
    });
  } catch (error) {
    console.error("Dashboard route error:", error);
    res.status(500).json({ message: "Error fetching dashboard data" });
  }
});

export default router;
