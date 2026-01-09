const express = require("express");
const router = express.Router();
const Post = require("../models/Post");

/** Helper to initialize fields safely */
function ensureReactionFields(post) {
  if (!post.reactions)
    post.reactions = { heart: 0, smile: 0, sad: 0, fire: 0 };
  if (!post.reactedUsers)
    post.reactedUsers = {};
  if (!post.comments)
    post.comments = [];
}

/** ---------------- Create a new post ---------------- */
router.post("/", async (req, res) => {
  try {
    const payload = {
      ...req.body,
      title: req.body?.title || "New Post",
      content: req.body?.content || "",
      author: req.body?.author || "Anonymous",
      room: req.body?.room || "General",
      reactions: { heart: 0, smile: 0, sad: 0, fire: 0 },
      reactedUsers: {},
      comments: [],
    };

    const post = new Post(payload);
    await post.save();
    res.status(201).json(post);
  } catch (err) {
    console.error("POST /posts error:", err);
    res.status(500).json({ message: err.message });
  }
});

/** ---------------- Get posts by room ---------------- */
router.get("/", async (req, res) => {
  try {
    const room = req.query.room;
    const filter = room ? { room } : {};

    const posts = await Post.find(filter).sort({ createdAt: -1 }).lean();

    posts.forEach((post) => {
      ensureReactionFields(post);

      // Recompute reactions counts from reactedUsers to prevent inconsistency
      post.reactions = { heart: 0, smile: 0, sad: 0, fire: 0 };
      Object.values(post.reactedUsers).forEach((reaction) => {
        if (post.reactions[reaction] !== undefined) {
          post.reactions[reaction]++;
        }
      });

      // Sort comments newest first
      if (post.comments.length > 1) {
        post.comments.sort(
          (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
        );
      }
    });

    res.status(200).json(posts);
  } catch (err) {
    console.error("GET /posts error:", err);
    res.status(500).json({ message: err.message });
  }
});

/** ---------------- React to a post ---------------- */
router.post("/:id/react", async (req, res) => {
  try {
    const { id } = req.params;
    const { type, username } = req.body;

    if (!username)
      return res.status(400).json({ message: "Missing username" });

    const validTypes = ["heart", "smile", "sad", "fire"];
    if (!validTypes.includes(type))
      return res.status(400).json({ message: "Invalid reaction type" });

    const post = await Post.findById(id);
    if (!post) return res.status(404).json({ message: "Post not found" });

    ensureReactionFields(post);

    const prevReaction = post.reactedUsers[username];

    if (prevReaction === type) {
      post.reactions[type] = Math.max(0, (post.reactions[type] || 0) - 1);
      delete post.reactedUsers[username];
    } else {
      if (prevReaction) {
        post.reactions[prevReaction] = Math.max(
          0,
          (post.reactions[prevReaction] || 0) - 1
        );
      }
      post.reactions[type] = (post.reactions[type] || 0) + 1;
      post.reactedUsers[username] = type;
    }

    await post.save();

    res.json({
      _id: post._id,
      reactions: post.reactions,
      reactedUsers: post.reactedUsers,
    });
  } catch (err) {
    console.error("POST /posts/:id/react error:", err);
    res.status(500).json({ message: err.message });
  }
});

/** ---------------- Add a comment ---------------- */
router.post("/:id/comment", async (req, res) => {
  try {
    const { id } = req.params;
    const { text, author } = req.body;

    if (!text || !text.trim())
      return res.status(400).json({ message: "Comment text required" });

    const post = await Post.findById(id);
    if (!post) return res.status(404).json({ message: "Post not found" });

    post.comments.push({
      text: text.trim(),
      author: author || "Anonymous",
    });

    post.comments.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    await post.save();
    res.json(post);
  } catch (err) {
    console.error("POST /posts/:id/comment error:", err);
    res.status(500).json({ message: err.message });
  }
});

/** ---------------- Like or dislike a comment ---------------- */
router.post("/:postId/comment/:commentId/like", async (req, res) => {
  try {
    const { postId, commentId } = req.params;
    const { action, username } = req.body;

    if (!username)
      return res.status(400).json({ message: "Missing username" });
    if (!["like", "dislike"].includes(action))
      return res.status(400).json({ message: "Invalid action" });

    const post = await Post.findById(postId);
    if (!post) return res.status(404).json({ message: "Post not found" });

    const comment = post.comments.id(commentId);
    if (!comment)
      return res.status(404).json({ message: "Comment not found" });

    comment.likedBy = comment.likedBy || [];
    comment.dislikedBy = comment.dislikedBy || [];

    const alreadyLiked = comment.likedBy.includes(username);
    const alreadyDisliked = comment.dislikedBy.includes(username);

    if (action === "like") {
      if (alreadyLiked) {
        comment.likedBy = comment.likedBy.filter((u) => u !== username);
      } else {
        comment.dislikedBy = comment.dislikedBy.filter((u) => u !== username);
        comment.likedBy.push(username);
      }
    } else if (action === "dislike") {
      if (alreadyDisliked) {
        comment.dislikedBy = comment.dislikedBy.filter((u) => u !== username);
      } else {
        comment.likedBy = comment.likedBy.filter((u) => u !== username);
        comment.dislikedBy.push(username);
      }
    }

    await post.save();
    res.json(post);
  } catch (err) {
    console.error("POST /posts/:postId/comment/:commentId/like error:", err);
    res.status(500).json({ message: err.message });
  }
});

/** ---------------- Delete a comment ---------------- */
router.delete("/:postId/comment/:commentId", async (req, res) => {
  try {
    const { postId, commentId } = req.params;
    const username = req.body.username;

    const post = await Post.findById(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });

    const comment = post.comments.id(commentId);
    if (!comment) return res.status(404).json({ error: "Comment not found" });

    if (comment.author !== username)
      return res.status(403).json({ error: "Not authorized to delete" });

    comment.deleteOne();
    await post.save();

    res.json({ message: "Comment deleted successfully" });
  } catch (err) {
    console.error("Error deleting comment:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

/** ---------------- Delete a post ---------------- */
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const username = req.body?.username;

    if (!username)
      return res.status(400).json({ message: "Missing username" });

    const post = await Post.findById(id);
    if (!post) return res.status(404).json({ message: "Post not found" });

    if (post.author !== username) {
      return res
        .status(403)
        .json({ message: "You can only delete your own post" });
    }

    await Post.findByIdAndDelete(id);
    res.json({ message: "Post deleted successfully" });
  } catch (err) {
    console.error("DELETE /posts/:id error:", err);
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
