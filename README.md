# Loop – AI-Powered Developer Collaboration Platform

Loop is an AI-powered developer collaboration platform designed to help teams organize projects, manage tasks, communicate in real time, and use AI to improve their development workflow.

🌐 **Live Demo:** https://loop-collaboration-platform.vercel.app/

💻 **GitHub Repository:** https://github.com/gori1205/loop-collaboration-platform

## 🚀 Features

- **User Authentication:** Secure registration and login using JWT and password hashing.
- **Project Management:** Create and manage development projects.
- **Task Management:** Create and organize tasks using a project board with To Do, In Progress, and Done columns.
- **Real-Time Team Chat:** Communicate with project members using Socket.IO.
- **AI Discussion Summary:** Generate summaries of project discussions using Google Gemini.
- **AI Task Generation:** Generate and save actionable tasks using AI.
- **Responsive Interface:** Clean and modern user interface.

## 🛠️ Tech Stack

| Category | Technologies |
|---|---|
| Frontend | React.js, Vite, CSS |
| Backend | Node.js, Express.js |
| Database | PostgreSQL |
| Authentication | JWT, bcryptjs |
| Real-Time Communication | Socket.IO |
| AI Integration | Google Gemini API |
| Frontend Deployment | Vercel |
| Backend Deployment | Render |
| Database Hosting | Neon PostgreSQL |

## 🏗️ Project Architecture

- `src/` – React frontend components and API integration.
- `server/` – Express backend, database connection, authentication, and API routes.
- `styles.css` – Application styling.
- `vite.config.js` – Vite development configuration.

## ⚙️ Installation and Setup

### 1. Clone the repository

```bash
git clone https://github.com/gori1205/loop-collaboration-platform.git
cd loop-collaboration-platform
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the project root:

```env
PORT=4000
DATABASE_URL=your_postgresql_connection_string
JWT_SECRET=your_secure_random_secret
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

Never commit your actual `.env` file or API keys.

### 4. Start the application

```bash
npm run dev
```

The frontend runs at `http://localhost:5173` and the backend runs at `http://localhost:4000`.

## ☁️ Deployment

- Frontend: Vercel
- Backend: Render
- Database: Neon PostgreSQL

## 🎯 Project Objective

The objective of Loop is to bring project management, team communication, and AI-powered development assistance into one collaborative workspace.

## 👩‍💻 Developer

**Gori Biswas**

B.Tech – Computer Science and Engineering

GitHub: https://github.com/gori1205

LinkedIn: https://www.linkedin.com/in/gori-biswas-6b3307297

---

⭐ If you find this project interesting, feel free to explore the repository!
