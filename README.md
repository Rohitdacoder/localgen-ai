# LocalGen AI

**Generate AI images and videos using your own computer.**

LocalGen AI is a web-based platform that connects to [ComfyUI](https://github.com/comfyanonymous/ComfyUI) to generate images and videos locally.

✨ Features

- **Text to Image** – Create images from text prompts.
- **Image to Image** – Transform existing images.
- **Text to Video** – Generate videos from text prompts.
- **Image to Video** – Turn images into videos.
- **Live Progress** – Track generation in real time.
- **Generation History** – View and download previous results.
- **Job Queue** – Manage multiple generation requests.

## 🛠️ Tech Stack

- React + TypeScript
- Node.js + Express
- ComfyUI
- WebSockets
- Tailwind CSS

## 🚀 Getting Started

### Requirements

- Node.js
- npm
- ComfyUI installed and running
- An AI model compatible with your ComfyUI workflow

### 1. Clone the repository

```bash
git clone https://github.com/Rohitdacoder/localgen-ai.git
cd localgen-ai
```

### 2. Setup the Gateway

```bash
cd gateway
npm install
Copy-Item .env.example .env
```

Configure the required environment variables in `gateway/.env`.

### 3. Setup the Frontend

Open another terminal:

```bash
cd frontend
npm install
Copy-Item .env.example .env
```

Configure the frontend environment variables if needed.

### 4. Start the Application

Start the gateway:

```bash
cd gateway
npm run dev
```

Start the frontend in another terminal:

```bash
cd frontend
npm run dev
```

Open the local URL shown by Vite in your browser.

Make sure ComfyUI is running and accessible to the gateway.

## 📁 Project Structure

```text
localgen-ai/
├── frontend/    # React application
├── gateway/     # Node.js API gateway
├── scripts/     # Helper scripts
└── README.md
```

## 🔒 Security

LocalGen AI includes visitor isolation, request limits, secure session handling and optional Cloudflare Turnstile verification.

**Note:** This project is under active development. Setup and configuration may change.

## 👨‍💻 Author

**Rohit Sharma**

[GitHub](https://github.com/Rohitdacoder)