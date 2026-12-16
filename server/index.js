
require("dotenv").config();

const express = require("express");
const http = require("http");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");
const { pool, setupDb } = require("./db");

const app = express();
const server = http.createServer(app);

const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL =
  process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

if (!JWT_SECRET) {
  throw new Error("JWT_SECRET is missing from .env");
}

app.use(cors({
  origin: process.env.CLIENT_URL || "http://localhost:5173",
  credentials: true
}));

app.use(express.json({ limit: "1mb" }));

const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL || "http://localhost:5173",
    methods: ["GET", "POST"]
  }
});

// ========================================
// AUTHENTICATION
// ========================================

function createToken(user) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      name: user.name
    },
    JWT_SECRET,
    { expiresIn: "7d" }
  );
}

function authenticate(req, res, next) {
  const header = req.headers.authorization;

  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({
      error: "Please sign in again."
    });
  }

  const token = header.split(" ")[1];

  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (error) {
    return res.status(401).json({
      error: "Session expired. Please log in again."
    });
  }
}

async function isProjectMember(projectId, userId) {
  const result = await pool.query(
    `SELECT 1
     FROM project_members
     WHERE project_id = $1 AND user_id = $2`,
    [projectId, userId]
  );

  return result.rowCount > 0;
}

// ========================================
// HEALTH CHECK
// ========================================

app.get("/", (req, res) => {
  res.json({
    message: "Loop Collaboration Platform API is running.",
    status: "success"
  });
});

app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");

    res.json({
      status: "success",
      database: "connected"
    });
  } catch (error) {
    res.status(500).json({
      status: "error",
      database: "disconnected"
    });
  }
});

// ========================================
// REGISTER
// ========================================

app.post("/api/auth/register", async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        error: "All fields are required."
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        error: "Password must contain at least 8 characters."
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existing = await pool.query(
      "SELECT id FROM users WHERE email = $1",
      [normalizedEmail]
    );

    if (existing.rowCount > 0) {
      return res.status(409).json({
        error: "Email is already registered."
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email`,
      [name.trim(), normalizedEmail, passwordHash]
    );

    const user = result.rows[0];
    const token = createToken(user);

    res.status(201).json({
      message: "Account created successfully.",
      token,
      user
    });

  } catch (error) {
    console.error("Registration error:", error);

    res.status(500).json({
      error: "Unable to create account."
    });
  }
});

// ========================================
// LOGIN
// ========================================

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        error: "Email and password are required."
      });
    }

    const result = await pool.query(
      `SELECT id, name, email, password_hash
       FROM users
       WHERE email = $1`,
      [email.trim().toLowerCase()]
    );

    if (result.rowCount === 0) {
      return res.status(401).json({
        error: "Invalid email or password."
      });
    }

    const user = result.rows[0];

    const validPassword = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!validPassword) {
      return res.status(401).json({
        error: "Invalid email or password."
      });
    }

    const token = createToken(user);

    res.json({
      message: "Login successful.",
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email
      }
    });

  } catch (error) {
    console.error("Login error:", error);

    res.status(500).json({
      error: "Unable to log in."
    });
  }
});

// ========================================
// CURRENT USER
// ========================================

app.get("/api/auth/me", authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, email
       FROM users
       WHERE id = $1`,
      [req.user.id]
    );

    if (!result.rowCount) {
      return res.status(404).json({
        error: "User not found."
      });
    }

    res.json(result.rows[0]);

  } catch (error) {
    console.error(error);

    res.status(500).json({
      error: "Unable to retrieve user."
    });
  }
});

// ========================================
// GET PROJECTS
// ========================================

app.get("/api/projects", authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.id, p.name, p.description, p.owner_id,
              pm.role
       FROM projects p
       JOIN project_members pm
         ON pm.project_id = p.id
       WHERE pm.user_id = $1
       ORDER BY p.created_at DESC`,
      [req.user.id]
    );

    res.json(result.rows);

  } catch (error) {
    console.error("Get projects error:", error);

    res.status(500).json({
      error: "Unable to load projects."
    });
  }
});

// ========================================
// CREATE PROJECT
// ========================================

app.post("/api/projects", authenticate, async (req, res) => {
  const client = await pool.connect();

  try {
    const { name, description = "" } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        error: "Project name is required."
      });
    }

    await client.query("BEGIN");

    const projectResult = await client.query(
      `INSERT INTO projects (name, description, owner_id)
       VALUES ($1, $2, $3)
       RETURNING id, name, description, owner_id`,
      [name.trim(), description, req.user.id]
    );

    const project = projectResult.rows[0];

    await client.query(
      `INSERT INTO project_members
       (project_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
      [project.id, req.user.id]
    );

    await client.query(
      `INSERT INTO messages (project_id, user_id, body)
       VALUES ($1, $2, $3)`,
      [
        project.id,
        req.user.id,
        "Hello team! Welcome to our Loop collaboration workspace."
      ]
    );

    await client.query("COMMIT");

    res.status(201).json(project);

  } catch (error) {
    await client.query("ROLLBACK");

    console.error("Create project error:", error);

    res.status(500).json({
      error: "Unable to create project."
    });

  } finally {
    client.release();
  }
});

// ========================================
// PROJECT BOARD
// ========================================

app.get(
  "/api/projects/:id/board",
  authenticate,
  async (req, res) => {
    try {
      const projectId = Number(req.params.id);

      if (
        !Number.isInteger(projectId) ||
        projectId <= 0
      ) {
        return res.status(400).json({
          error: "Invalid project ID."
        });
      }

      if (!await isProjectMember(projectId, req.user.id)) {
        return res.status(403).json({
          error: "You are not a member of this project."
        });
      }

      const [tasks, messages, members] = await Promise.all([
        pool.query(
          `SELECT t.id, t.project_id, t.title,
                  t.status, t.kind, t.assignee_id,
                  u.name AS assignee_name,
                  t.created_at
           FROM tasks t
           LEFT JOIN users u ON u.id = t.assignee_id
           WHERE t.project_id = $1
           ORDER BY t.created_at DESC`,
          [projectId]
        ),

        pool.query(
          `SELECT m.id, m.project_id, m.user_id,
                  m.body, m.created_at,
                  u.name
           FROM messages m
           JOIN users u ON u.id = m.user_id
           WHERE m.project_id = $1
           ORDER BY m.created_at ASC`,
          [projectId]
        ),

        pool.query(
          `SELECT u.id, u.name, u.email, pm.role
           FROM project_members pm
           JOIN users u ON u.id = pm.user_id
           WHERE pm.project_id = $1
           ORDER BY u.name`,
          [projectId]
        )
      ]);

      res.json({
        tasks: tasks.rows,
        messages: messages.rows,
        members: members.rows
      });

    } catch (error) {
      console.error("Board error:", error);

      res.status(500).json({
        error: "Unable to load project board."
      });
    }
  }
);

// ========================================
// CREATE TASK
// ========================================

app.post(
  "/api/projects/:id/tasks",
  authenticate,
  async (req, res) => {
    try {
      const projectId = Number(req.params.id);
      const { title, status = "todo", kind = "engineering" } = req.body;

      if (
        !Number.isInteger(projectId) ||
        projectId <= 0 ||
        !title ||
        !title.trim()
      ) {
        return res.status(400).json({
          error: "A valid project and task title are required."
        });
      }

      if (!await isProjectMember(projectId, req.user.id)) {
        return res.status(403).json({
          error: "You are not a member of this project."
        });
      }

      if (!["todo", "progress", "done"].includes(status)) {
        return res.status(400).json({
          error: "Invalid task status."
        });
      }

      const result = await pool.query(
        `INSERT INTO tasks
         (project_id, title, status, kind)
         VALUES ($1, $2, $3, $4)
         RETURNING id, project_id, title,
                   status, kind, assignee_id,
                   created_at`,
        [projectId, title.trim(), status, kind]
      );

      const task = {
        ...result.rows[0],
        assignee_name: null
      };

      io.to(`project:${projectId}`).emit("task", task);

      res.status(201).json(task);

    } catch (error) {
      console.error("Create task error:", error);

      res.status(500).json({
        error: "Unable to create task."
      });
    }
  }
);

// ========================================
// SEND TEAM MESSAGE
// ========================================

app.post(
  "/api/projects/:id/messages",
  authenticate,
  async (req, res) => {
    try {
      const projectId = Number(req.params.id);
      const { body } = req.body;

      if (
        !Number.isInteger(projectId) ||
        projectId <= 0 ||
        !body ||
        !body.trim()
      ) {
        return res.status(400).json({
          error: "Message cannot be empty."
        });
      }

      if (!await isProjectMember(projectId, req.user.id)) {
        return res.status(403).json({
          error: "You are not a member of this project."
        });
      }

      const result = await pool.query(
        `INSERT INTO messages (project_id, user_id, body)
         VALUES ($1, $2, $3)
         RETURNING id, project_id, user_id, body, created_at`,
        [projectId, req.user.id, body.trim()]
      );

      const message = {
        ...result.rows[0],
        name: req.user.name
      };

      io.to(`project:${projectId}`).emit("message", message);

      res.status(201).json(message);

    } catch (error) {
      console.error("Send message error:", error);

      res.status(500).json({
        error: "Unable to send message."
      });
    }
  }
);

// ========================================
// GEMINI AI SERVICE
// ========================================

async function askGemini(prompt) {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is missing from .env");
  }

  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

  const response = await fetch(
    `${endpoint}?key=${encodeURIComponent(GEMINI_API_KEY)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: prompt }]
          }
        ],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 2048
        }
      })
    }
  );

  const result = await response.json();

  if (!response.ok) {
    console.error(
      "Gemini API error:",
      result.error?.message || response.status
    );

    throw new Error(
      result.error?.message || "Gemini API request failed."
    );
  }

  const text = result.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("")
    .trim();

  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }

  return text;
}

// ========================================
// AI TASK GENERATION AND DATABASE SAVING
// ========================================

app.post(
  "/api/projects/:id/ai/create-tasks",
  authenticate,
  async (req, res) => {
    const client = await pool.connect();

    try {
      const projectId = Number(req.params.id);
      const { context = "" } = req.body;

      if (!Number.isInteger(projectId) || projectId <= 0) {
        return res.status(400).json({
          error: "Invalid project ID."
        });
      }

      if (!(await isProjectMember(projectId, req.user.id))) {
        return res.status(403).json({
          error: "You are not a member of this project."
        });
      }

      const projectResult = await pool.query(
        "SELECT name, description FROM projects WHERE id = $1",
        [projectId]
      );

      if (!projectResult.rowCount) {
        return res.status(404).json({
          error: "Project not found."
        });
      }

      const project = projectResult.rows[0];

      const prompt = `
You are Loop AI, a project management assistant.

Project: ${project.name}
Description: ${project.description || "Not provided"}

Project discussions and existing tasks:
${String(context).slice(0, 12000)}

Extract only actionable, clearly supported tasks.

Return ONLY valid JSON in this exact format:
{
  "tasks": [
    {
      "title": "A short actionable task title",
      "kind": "engineering"
    }
  ]
}

Rules:
- Generate at most 5 tasks.
- Do not duplicate existing tasks.
- Do not invent requirements or decisions.
- Task titles must be clear and actionable.
- Use "engineering" as the kind unless another kind is clearly appropriate.
- If the project has no existing tasks or discussions, generate up to 5 useful starter tasks based on the project name and description.
- Do not return an empty tasks array when the project description provides enough information to suggest useful work.
- Generate practical development tasks such as authentication, database setup, frontend development, API integration, testing, and deployment when relevant.
- Do not include Markdown or explanations.
`;

      const aiText = await askGemini(prompt);
      console.log("GEMINI TASK RESPONSE:", aiText);
      // Remove optional Markdown code fences.
      const cleanedText = aiText
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "")
        .trim();

      let parsed;

      try {
        parsed = JSON.parse(cleanedText);
      } catch {
        throw new Error("Gemini returned invalid task JSON.");
      }

      if (!Array.isArray(parsed.tasks)) {
        throw new Error("AI response does not contain a task list.");
      }

      const generatedTasks = parsed.tasks
        .filter(
          (task) =>
            task &&
            typeof task.title === "string" &&
            task.title.trim()
        )
        .slice(0, 5);

      if (generatedTasks.length === 0) {
        return res.json({
          message: "No actionable tasks were found.",
          tasks: []
        });
      }

      await client.query("BEGIN");

      const savedTasks = [];

      for (const task of generatedTasks) {
        const result = await client.query(
          `INSERT INTO tasks
           (project_id, title, status, kind)
           VALUES ($1, $2, $3, $4)
           RETURNING id, project_id, title, status, kind,
                     assignee_id, created_at`,
          [
            projectId,
            task.title.trim().slice(0, 200),
            "todo",
            String(task.kind || "engineering").slice(0, 50)
          ]
        );

        savedTasks.push({
          ...result.rows[0],
          assignee_name: null
        });
      }

      await client.query("COMMIT");

      // Notify everyone currently viewing this project.
      for (const task of savedTasks) {
        io.to(`project:${projectId}`).emit("task", task);
      }

      res.status(201).json({
        message: "AI-generated tasks saved successfully.",
        tasks: savedTasks
      });

    } catch (error) {
      await client.query("ROLLBACK");

      console.error("AI task generation error:", error);

      res.status(500).json({
        error: error.message || "Unable to generate tasks."
      });

    } finally {
      client.release();
    }
  }
);

// ========================================
// LOOP AI
// ========================================

app.post(
  "/api/projects/:id/ai",
  authenticate,
  async (req, res) => {
    try {
      const projectId = Number(req.params.id);
      const { action, context = "" } = req.body;

      if (
        !Number.isInteger(projectId) ||
        projectId <= 0 ||
        !action
      ) {
        return res.status(400).json({
          error: "Invalid AI request."
        });
      }

      if (!await isProjectMember(projectId, req.user.id)) {
        return res.status(403).json({
          error: "You are not a member of this project."
        });
      }

      const projectResult = await pool.query(
        "SELECT name, description FROM projects WHERE id = $1",
        [projectId]
      );

      const project = projectResult.rows[0];

      const prompt = `
You are Loop AI, an intelligent project management assistant.

Project: ${project.name}
Description: ${project.description || "Not provided"}

Current workspace context:
${String(context).slice(0, 12000)}

User request:
${action}

Instructions:
1. Analyze the available project context.
2. Provide accurate and practical recommendations.
3. Identify decisions, blockers and next steps when relevant.
4. Do not invent conversations, decisions, task owners or deadlines.
5. If information is missing, clearly say so.
6. Use clear Markdown headings and bullet points.
`;

      const answer = await askGemini(prompt);

      res.json({
        text: answer
      });

    } catch (error) {
      console.error("Loop AI error:", error);

      res.status(500).json({
        error: "Loop AI failed: " + error.message
      });
    }
  }
);

// ========================================
// SOCKET.IO AUTHENTICATION
// ========================================

io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;

    if (!token) {
      return next(new Error("Authentication required."));
    }

    socket.user = jwt.verify(token, JWT_SECRET);

    next();

  } catch (error) {
    next(new Error("Invalid or expired session."));
  }
});

// ========================================
// SOCKET.IO REAL-TIME CONNECTION
// ========================================

io.on("connection", (socket) => {
  console.log("User connected:", socket.user.name);

  socket.on("join", async (projectId) => {
    try {
      const id = Number(projectId);

      if (!Number.isInteger(id) || id <= 0) {
        return socket.emit("join_error", {
          error: "Invalid project ID."
        });
      }

      const member = await isProjectMember(
        id,
        socket.user.id
      );

      if (!member) {
        return socket.emit("join_error", {
          error: "You are not a member of this project."
        });
      }

      socket.join(`project:${id}`);

      socket.emit("joined", {
        projectId: id
      });

    } catch (error) {
      console.error("Socket join error:", error);

      socket.emit("join_error", {
        error: "Unable to join project."
      });
    }
  });

  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.user.name);
  });
});

// ========================================
// ERROR HANDLING
// ========================================

app.use((req, res) => {
  res.status(404).json({
    error: "API endpoint not found."
  });
});

app.use((error, req, res, next) => {
  console.error("Server error:", error);

  if (res.headersSent) {
    return next(error);
  }

  res.status(500).json({
    error: "Internal server error."
  });
});

// ========================================
// START SERVER
// ========================================

async function startServer() {
  try {
    await setupDb();

    await pool.query("SELECT 1");

    server.listen(PORT, () => {
      console.log("--------------------------------");
      console.log("LOOP COLLABORATION PLATFORM");
      console.log("--------------------------------");
      console.log(`Server running: http://localhost:${PORT}`);
      console.log("PostgreSQL: Connected");
      console.log(`Gemini model: ${GEMINI_MODEL}`);
      console.log("Socket.IO: Ready");
      console.log("--------------------------------");
    });

  } catch (error) {
    console.error("Server startup failed:", error);
    process.exit(1);
  }
}

startServer();

// ========================================
// GRACEFUL SHUTDOWN
// ========================================

async function shutdown() {
  console.log("Shutting down server...");

  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
