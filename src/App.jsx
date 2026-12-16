
import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { api, setToken, getToken } from "./api";

export default function App() {
  // Authentication
  const [user, setUser] = useState(null);
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({
    name: "",
    email: "",
    password: "",
  });

  // Projects and board
  const [projects, setProjects] = useState([]);
  const [project, setProject] = useState(null);
  const [board, setBoard] = useState({
    tasks: [],
    messages: [],
    members: [],
  });

  // Forms
  const [projectName, setProjectName] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [message, setMessage] = useState("");
  const [aiPrompt, setAiPrompt] = useState("");

  // UI
  const [activeView, setActiveView] = useState("board");
  const [aiResponse, setAiResponse] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // --------------------------------
  // RESTORE LOGIN SESSION
  // --------------------------------

  useEffect(() => {
    if (!getToken()) return;

    let cancelled = false;

    async function restoreSession() {
      try {
        const data = await api("/auth/me");

        if (!cancelled) {
          // Backend returns the user object directly
          setUser(data.user || data);
        }
      } catch (err) {
        if (!cancelled) {
          setToken(null);
          setUser(null);
          setError(err.message);
        }
      }
    }

    restoreSession();

    return () => {
      cancelled = true;
    };
  }, []);

  // --------------------------------
  // LOAD PROJECTS AFTER LOGIN
  // --------------------------------

  useEffect(() => {
    if (user) {
      loadProjects();
    }
  }, [user]);

  // --------------------------------
  // LOAD BOARD WHEN PROJECT CHANGES
  // --------------------------------

  useEffect(() => {
    if (!project?.id) {
      setBoard({
        tasks: [],
        messages: [],
        members: [],
      });
      return;
    }

    loadBoard();
  }, [project?.id]);

  // --------------------------------
  // SOCKET.IO REAL-TIME CONNECTION
  // --------------------------------

  useEffect(() => {
    if (!user || !project?.id || !getToken()) return;

    const connection = io(import.meta.env.VITE_API_URL || undefined, {
      auth: {
        token: getToken(),
      },
    });

    connection.on("connect", () => {
      connection.emit("join", project.id);
    });

    connection.on("join_error", (data) => {
      setError(data.error || "Unable to join project.");
    });

    connection.on("task", (newTask) => {
      setBoard((previous) => ({
        ...previous,
        tasks: [
          ...previous.tasks.filter(
            (task) => task.id !== newTask.id
          ),
          newTask,
        ],
      }));
    });

    connection.on("message", (newMessage) => {
      setBoard((previous) => ({
        ...previous,
        messages: [
          ...previous.messages.filter(
            (item) => item.id !== newMessage.id
          ),
          newMessage,
        ],
      }));
    });

    connection.on("connect_error", (err) => {
      console.error("Socket connection error:", err.message);
    });

    return () => {
      connection.disconnect();
    };
  }, [user, project?.id]);

  // --------------------------------
  // LOGIN AND REGISTRATION
  // --------------------------------

  async function handleAuth(event) {
    event.preventDefault();

    setError("");
    setNotice("");
    setLoading(true);

    try {
      const endpoint =
        authMode === "login"
          ? "/auth/login"
          : "/auth/register";

      const payload =
        authMode === "login"
          ? {
              email: authForm.email.trim(),
              password: authForm.password,
            }
          : {
              name: authForm.name.trim(),
              email: authForm.email.trim(),
              password: authForm.password,
            };

      const data = await api(endpoint, {
        method: "POST",
        body: JSON.stringify(payload),
      });

      if (!data.token || !data.user) {
        throw new Error("Invalid authentication response.");
      }

      setToken(data.token);
      setUser(data.user);

      setAuthForm({
        name: "",
        email: "",
        password: "",
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // --------------------------------
  // LOAD PROJECTS
  // --------------------------------

  async function loadProjects() {
    try {
      const data = await api("/projects");

      // Your backend returns an array directly.
      const list = Array.isArray(data)
        ? data
        : data.projects || [];

      setProjects(list);

      setProject((current) => {
        if (
          current &&
          list.some((item) => item.id === current.id)
        ) {
          return current;
        }

        return list[0] || null;
      });
    } catch (err) {
      setError(err.message);
    }
  }

  // --------------------------------
  // CREATE PROJECT
  // --------------------------------

  async function createProject(event) {
    event.preventDefault();

    if (!projectName.trim()) {
      setError("Please enter a project name.");
      return;
    }

    setError("");
    setNotice("");
    setLoading(true);

    try {
      const data = await api("/projects", {
        method: "POST",
        body: JSON.stringify({
          name: projectName.trim(),
          description: projectDescription.trim(),
        }),
      });

      // Your backend returns the project object directly.
      const newProject = data.project || data;

      if (!newProject?.id) {
        throw new Error("Project was created but no project ID was returned.");
      }

      setProjectName("");
      setProjectDescription("");

      await loadProjects();

      setProject(newProject);
      setActiveView("board");

      setNotice("Project created successfully!");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // --------------------------------
  // LOAD PROJECT BOARD
  // --------------------------------

  async function loadBoard() {
    if (!project?.id) return;

    try {
      const data = await api(
        `/projects/${project.id}/board`
      );

      setBoard({
        tasks: data.tasks || [],
        messages: data.messages || [],
        members: data.members || [],
      });
    } catch (err) {
      setError(err.message);
    }
  }

  // --------------------------------
  // CREATE TASK
  // --------------------------------

  async function createTask(event) {
    event.preventDefault();

    if (!project?.id) {
      setError("Please select a project first.");
      return;
    }

    if (!taskTitle.trim()) {
      setError("Please enter a task title.");
      return;
    }

    setError("");

    try {
      await api(`/projects/${project.id}/tasks`, {
        method: "POST",
        body: JSON.stringify({
          title: taskTitle.trim(),
          kind: "engineering",
          status: "todo",
        }),
      });

      setTaskTitle("");
      await loadBoard();

      setNotice("Task created successfully!");
    } catch (err) {
      setError(err.message);
    }
  }

  // --------------------------------
  // SEND TEAM MESSAGE
  // --------------------------------

  async function sendMessage(event) {
    event.preventDefault();

    if (!project?.id || !message.trim()) return;

    setError("");

    try {
      await api(`/projects/${project.id}/messages`, {
        method: "POST",
        body: JSON.stringify({
          body: message.trim(),
        }),
      });

      setMessage("");
      await loadBoard();

      setNotice("Message sent!");
    } catch (err) {
      setError(err.message);
    }
  }

  // --------------------------------
  // GEMINI AI ASSISTANT
  // --------------------------------

  async function askAI(action) {
    if (!project?.id) {
      setError("Please create or select a project first.");
      return;
    }

    setError("");
    setAiResponse("");
    setLoading(true);

    try {
      const context = JSON.stringify({
        project: project.name,
        tasks: board.tasks,
        messages: board.messages,
      });

      // Backend expects action and context,
      // not prompt and messages.
      const data = await api(
        `/projects/${project.id}/ai`,
        {
          method: "POST",
          body: JSON.stringify({
            action,
            context,
          }),
        }
      );

      setAiResponse(
        data.text ||
        data.answer ||
        "No response received from Loop AI."
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }
async function generateAITasks() {
  if (!project?.id) {
    setError("Please select a project first.");
    return;
  }

  setError("");
  setNotice("");
  setLoading(true);

  try {
    const context = JSON.stringify({
      project: project.name,
      tasks: board.tasks,
      messages: board.messages,
    });

    const data = await api(`/projects/${project.id}/ai/create-tasks`, {
      method: "POST",
      body: JSON.stringify({ context }),
    });

    const generatedTasks = data.tasks || [];

    await loadBoard();

    setAiResponse(
      generatedTasks.length
        ? `Successfully generated and saved ${generatedTasks.length} tasks:\n\n${generatedTasks.map((task, index) => `${index + 1}. ${task.title}`).join("\n")}`
        : "No new actionable tasks were found."
    );

    setNotice(data.message || "AI task generation completed.");
  } catch (err) {
    setError(err.message);
  } finally {
    setLoading(false);
  }
}
  // --------------------------------
  // LOGOUT
  // --------------------------------

  function logout() {
    setToken(null);

    localStorage.removeItem("loop_user");

    setUser(null);
    setProjects([]);
    setProject(null);

    setBoard({
      tasks: [],
      messages: [],
      members: [],
    });

    setAiResponse("");
    setError("");
    setNotice("");
    setActiveView("board");
  }

  // =================================
  // LOGIN / REGISTER SCREEN
  // =================================

  if (!user) {
    return (
      <main className="auth-screen">
        <section className="auth-card">

          <div className="brand">
            <span className="brand-icon">L</span>
            <h1>Loop</h1>
          </div>

          <p className="muted">
            Your team's workspace, powered by AI.
          </p>

          <h2>
            {authMode === "login"
              ? "Welcome back"
              : "Create your account"}
          </h2>

          {error && <p className="error">{error}</p>}

          <form onSubmit={handleAuth}>

            {authMode === "register" && (
              <label>
                Full name

                <input
                  type="text"
                  required
                  value={authForm.name}
                  onChange={(e) =>
                    setAuthForm({
                      ...authForm,
                      name: e.target.value,
                    })
                  }
                  placeholder="Enter your name"
                />
              </label>
            )}

            <label>
              Email address

              <input
                type="email"
                required
                value={authForm.email}
                onChange={(e) =>
                  setAuthForm({
                    ...authForm,
                    email: e.target.value,
                  })
                }
                placeholder="you@example.com"
              />
            </label>

            <label>
              Password

              <input
                type="password"
                required
                minLength={8}
                value={authForm.password}
                onChange={(e) =>
                  setAuthForm({
                    ...authForm,
                    password: e.target.value,
                  })
                }
                placeholder="Enter your password"
              />
            </label>

            <button
              className="primary-btn"
              type="submit"
              disabled={loading}
            >
              {loading
                ? "Please wait..."
                : authMode === "login"
                  ? "Log in"
                  : "Create account"}
            </button>

          </form>

          <p className="auth-switch">
            {authMode === "login"
              ? "Don't have an account?"
              : "Already have an account?"}

            <button
              type="button"
              className="text-btn"
              onClick={() => {
                setAuthMode(
                  authMode === "login"
                    ? "register"
                    : "login"
                );
                setError("");
              }}
            >
              {authMode === "login"
                ? "Sign up"
                : "Log in"}
            </button>
          </p>

        </section>
      </main>
    );
  }

  // =================================
  // MAIN APPLICATION
  // =================================

  return (
    <div className="app-layout">

      {/* SIDEBAR */}

      <aside className="sidebar">

        <div className="brand">
          <span className="brand-icon">L</span>
          <h1>Loop</h1>
        </div>

        <p className="sidebar-label">WORKSPACE</p>

        <button
          className={`nav-link ${
            activeView === "dashboard" ? "active" : ""
          }`}
          onClick={() => setActiveView("dashboard")}
        >
          ◫ Dashboard
        </button>

        <p className="sidebar-label">YOUR PROJECTS</p>

        {projects.map((item) => (
          <button
            key={item.id}
            className={`nav-link ${
              project?.id === item.id ? "active" : ""
            }`}
            onClick={() => {
              setProject(item);
              setActiveView("board");
              setError("");
              setNotice("");
            }}
          >
            ◈ {item.name}
          </button>
        ))}

        <form
          className="sidebar-create"
          onSubmit={createProject}
        >
          <input
            type="text"
            required
            placeholder="New project name"
            value={projectName}
            onChange={(e) =>
              setProjectName(e.target.value)
            }
          />

          <input
            type="text"
            placeholder="Description (optional)"
            value={projectDescription}
            onChange={(e) =>
              setProjectDescription(e.target.value)
            }
          />

          <button
            className="primary-btn"
            type="submit"
            disabled={loading}
          >
            {loading ? "Creating..." : "+ Create project"}
          </button>
        </form>

        <div className="sidebar-bottom">

          <div className="profile">
            <div className="avatar">
              {(user.name || "U")
                .charAt(0)
                .toUpperCase()}
            </div>

            <div>
              <strong>{user.name}</strong>
              <small>{user.email}</small>
            </div>
          </div>

          <button
            className="logout-btn"
            onClick={logout}
          >
            Log out
          </button>

        </div>

      </aside>

      {/* MAIN CONTENT */}

      <main className="main-content">

        <header className="topbar">

          <div>
            <p className="muted">
              Workspace / {project?.name || "Projects"}
            </p>

            <h2>
              {activeView === "dashboard"
                ? "Dashboard"
                : project?.name || "Select a project"}
            </h2>
          </div>

          <button
            className="ai-btn"
            onClick={() => setActiveView("ai")}
          >
            ✦ Loop AI
          </button>

        </header>

        {error && (
          <p className="error">{error}</p>
        )}

        {notice && (
          <p className="success-notice">{notice}</p>
        )}

        {/* DASHBOARD */}

        {activeView === "dashboard" && (
          <section className="content-section">

            <h2>Welcome, {user.name}!</h2>

            <p className="muted">
              Select a project or create a new workspace.
            </p>

            <div className="project-grid">

              {projects.map((item) => (
                <button
                  className="project-card"
                  key={item.id}
                  onClick={() => {
                    setProject(item);
                    setActiveView("board");
                  }}
                >
                  <h3>{item.name}</h3>

                  <p>
                    {item.description || "Team project"}
                  </p>

                  <span>Open project →</span>
                </button>
              ))}

              {projects.length === 0 && (
                <p className="muted">
                  No projects yet. Create your first project
                  using the left sidebar.
                </p>
              )}

            </div>
          </section>
        )}

        {/* PROJECT VIEWS */}

        {activeView !== "dashboard" && (
          <>

            <nav className="view-tabs">

              {["board", "chat", "ai"].map((view) => (
                <button
                  key={view}
                  className={
                    activeView === view ? "active" : ""
                  }
                  onClick={() => setActiveView(view)}
                >
                  {view === "ai"
                    ? "✦ AI Assistant"
                    : view.charAt(0).toUpperCase() +
                      view.slice(1)}
                </button>
              ))}

            </nav>

            {!project && (
              <section className="content-section">
                <h2>No project selected</h2>
                <p className="muted">
                  Create a project from the left sidebar to
                  start collaborating.
                </p>
              </section>
            )}

            {/* BOARD */}

            {activeView === "board" && project && (
              <section className="content-section">

                <div className="section-heading">
                  <div>
                    <h2>Project board</h2>
                    <p className="muted">
                      Organize your team's work.
                    </p>
                  </div>
                </div>

                <form
                  className="create-task-form"
                  onSubmit={createTask}
                >
                  <input
                    type="text"
                    placeholder="Add a new task..."
                    value={taskTitle}
                    onChange={(e) =>
                      setTaskTitle(e.target.value)
                    }
                  />

                  <button className="primary-btn">
                    Add task
                  </button>
                </form>

                <div className="board">

                  {[
                    ["todo", "To do"],
                    ["progress", "In progress"],
                    ["done", "Done"],
                  ].map(([status, label]) => (
                    <div
                      className="board-column"
                      key={status}
                    >
                      <h3>
                        {label}

                        <span>
                          {
                            board.tasks.filter(
                              (task) =>
                                task.status === status
                            ).length
                          }
                        </span>
                      </h3>

                      {board.tasks
                        .filter(
                          (task) => task.status === status
                        )
                        .map((task) => (
                          <article
                            className="task-card"
                            key={task.id}
                          >
                            <h4>{task.title}</h4>

                            <p className="muted">
                              {task.kind || "Engineering"}
                            </p>

                            {task.assignee_name && (
                              <small>
                                Assigned to: {task.assignee_name}
                              </small>
                            )}
                          </article>
                        ))}

                    </div>
                  ))}

                </div>

                {board.tasks.length === 0 && (
                  <p className="muted">
                    No tasks yet. Add your first task above.
                  </p>
                )}

              </section>
            )}

            {/* TEAM CHAT */}

            {activeView === "chat" && project && (
              <section className="content-section chat-section">

                <h2>Team chat</h2>

                <div className="messages">

                  {board.messages.map((item) => (
                    <article
                      className="message-card"
                      key={item.id}
                    >
                      <strong>
                        {item.name || "Team member"}
                      </strong>

                      <p>{item.body}</p>

                      <small>
                        {item.created_at
                          ? new Date(
                              item.created_at
                            ).toLocaleString()
                          : ""}
                      </small>
                    </article>
                  ))}

                  {board.messages.length === 0 && (
                    <p className="muted">
                      No messages yet. Start the conversation!
                    </p>
                  )}

                </div>

                <form
                  className="message-form"
                  onSubmit={sendMessage}
                >
                  <input
                    type="text"
                    placeholder="Write a message..."
                    value={message}
                    onChange={(e) =>
                      setMessage(e.target.value)
                    }
                  />

                  <button className="primary-btn">
                    Send
                  </button>
                </form>

              </section>
            )}

            {/* AI ASSISTANT */}

            {activeView === "ai" && project && (
              <section className="content-section ai-section">

                <h2>✦ Loop AI Assistant</h2>

                <p className="muted">
                  Turn team discussions into useful next steps.
                </p>

                <div className="ai-actions">

                  <button
                    onClick={() =>
                      askAI(
                        "Summarize the recent project discussions. Identify important decisions, blockers and next steps."
                      )
                    }
                    disabled={loading}
                  >
                    Summarize discussions
                  </button>

                <button
                    onClick={generateAITasks}
                    disabled={loading}
                >
                    {loading ? "Generating tasks..." : "Generate and save tasks"}
                </button>

                  <button
                    onClick={() =>
                      askAI(
                        "Suggest practical code review feedback for this project."
                      )
                    }
                    disabled={loading}
                  >
                    Code review suggestions
                  </button>

                </div>

                <form
                  className="ai-prompt-form"
                  onSubmit={(event) => {
                    event.preventDefault();

                    if (!aiPrompt.trim()) return;

                    askAI(aiPrompt.trim());
                    setAiPrompt("");
                  }}
                >
                  <textarea
                    value={aiPrompt}
                    onChange={(e) =>
                      setAiPrompt(e.target.value)
                    }
                    placeholder="Ask Loop AI something..."
                  />

                  <button
                    className="primary-btn"
                    disabled={loading}
                  >
                    {loading ? "Thinking..." : "Ask AI"}
                  </button>
                </form>

                {loading && (
                  <p className="muted">
                    Loop AI is preparing your response...
                  </p>
                )}

                {aiResponse && (
                  <div className="ai-response">
                    <h3>AI response</h3>
                    <p>{aiResponse}</p>
                  </div>
                )}

              </section>
            )}

          </>
        )}

      </main>
    </div>
  );
}
