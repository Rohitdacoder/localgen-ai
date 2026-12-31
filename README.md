\# LocalGen AI



\*\*A local AI image and video generation platform powered by ComfyUI.\*\*



LocalGen AI provides a web-based interface for generating images and videos using AI models running on your own machine. It connects a React frontend to a secure Node.js gateway, which communicates with a local ComfyUI instance.



\## Features



\- \*\*Text-to-Image:\*\* Generate images from text prompts.

\- \*\*Image-to-Image:\*\* Transform existing images using prompts.

\- \*\*Text-to-Video:\*\* Generate videos from text prompts.

\- \*\*Image-to-Video:\*\* Animate images into videos.

\- \*\*Live generation progress:\*\* Monitor generation jobs in real time.

\- \*\*Job queue:\*\* Manage generation requests through a queue.

\- \*\*Generation history:\*\* View previous generation jobs.

\- \*\*Download outputs:\*\* Access generated images and videos.

\- \*\*Job cancellation:\*\* Cancel supported generation jobs.

\- \*\*Visitor isolation:\*\* Keep visitor sessions and generation data separated.

\- \*\*Security controls:\*\* Rate limiting, request validation and Cloudflare Turnstile integration.



\## Architecture



```mermaid

flowchart TD

&#x20;   A\[User Browser] --> B\[React Frontend]

&#x20;   B --> C\[Node.js API Gateway]

&#x20;   C --> D\[Authentication and Security]

&#x20;   D --> E\[Job Queue]

&#x20;   E --> F\[ComfyUI API]

&#x20;   F --> G\[AI Models]

&#x20;   G --> H\[Generated Images and Videos]

&#x20;   H --> C

&#x20;   C --> B

```



ComfyUI runs locally and is accessed by the gateway. The ComfyUI interface and API should not be exposed directly to the public internet.



\## Technology Stack



| Component | Technologies |

|---|---|

| Frontend | React, TypeScript, Vite |

| Styling | Tailwind CSS |

| Backend | Node.js, Express, TypeScript |

| AI Engine | ComfyUI |

| Communication | REST API, WebSockets |

| Validation | Zod |

| Security | Helmet, CORS, Rate Limiting, Cloudflare Turnstile |

| Version Control | Git |



\## Project Structure



```text

localgen-ai/

├── frontend/

│   ├── src/

│   │   ├── api/

│   │   ├── components/

│   │   ├── pages/

│   │   ├── types/

│   │   └── utils/

│   ├── .env.example

│   └── package.json

│

├── gateway/

│   ├── src/

│   │   ├── middleware/

│   │   ├── routes/

│   │   ├── services/

│   │   └── utils/

│   ├── workflows/

│   ├── .env.example

│   └── package.json

│

├── scripts/

│   ├── Start-Gateway.ps1

│   ├── Start-Tunnel.ps1

│   └── Stop-LocalGen.ps1

│

└── .gitignore

```



\## Prerequisites



Before running LocalGen AI, make sure you have:



\- Node.js and npm installed.

\- Git installed.

\- ComfyUI installed and configured.

\- Required AI models and custom nodes installed in ComfyUI.

\- ComfyUI running locally on `127.0.0.1:8188` (default configuration).



The required models are managed separately through ComfyUI and are not included in this repository.



\## Installation



Clone the repository:



```bash

git clone https://github.com/Rohitdacoder/localgen-ai.git

cd localgen-ai

```



\### 1. Configure the Gateway



```bash

cd gateway

npm install

```



Create your local environment file:



\*\*Windows PowerShell:\*\*



```powershell

Copy-Item .env.example .env

```



Configure the values in `gateway/.env`.



Important settings:



```env

NODE\_ENV=development

HOST=127.0.0.1

PORT=3001



COMFYUI\_URL=http://127.0.0.1:8188



TRUST\_PROXY=false

SERVE\_FRONTEND=false



SESSION\_SECRET=your-strong-random-secret

TURNSTILE\_ENABLED=false

TURNSTILE\_SECRET\_KEY=

TURNSTILE\_EXPECTED\_HOSTNAMES=

```



Generate a strong random session secret before running the gateway.



For public deployments, configure Cloudflare Turnstile and the appropriate trusted proxy settings.



\### 2. Configure the Frontend



Open another terminal:



```bash

cd frontend

npm install

```



Create the local environment file:



\*\*Windows PowerShell:\*\*



```powershell

Copy-Item .env.example .env

```



The frontend environment variables:



```env

VITE\_GATEWAY\_BASE\_URL=

VITE\_TURNSTILE\_SITE\_KEY=

```



Leave `VITE\_GATEWAY\_BASE\_URL` empty for local development when using the Vite development proxy. Configure the public Turnstile Site Key when Turnstile is enabled.



Never put the Turnstile Secret Key in the frontend.



\## Running the Application



Make sure ComfyUI is running first.



\### Start the Backend Gateway



From the `gateway` directory:



```bash

npm run dev

```



The gateway runs at:



```text

http://127.0.0.1:3001

```



\### Start the Frontend



From the `frontend` directory:



```bash

npm run dev

```



The frontend runs at:



```text

http://127.0.0.1:5173

```



Open the frontend URL in your browser.



\## Production Build



Build the frontend:



```bash

cd frontend

npm run build

```



Build the gateway:



```bash

cd gateway

npm run build

```



Start the compiled gateway:



```bash

npm start

```



Configure production environment variables before deployment.



\## Security



LocalGen AI includes security-oriented controls such as:



\- HMAC-based visitor session tokens.

\- Visitor-level isolation for generation data.

\- Request validation.

\- Rate limiting.

\- CORS and origin validation.

\- Cloudflare Turnstile verification.

\- Restricted ComfyUI network exposure.

\- Controlled workflow templates.



\*\*Security recommendations:\*\*



\- Never commit `.env` files.

\- Never publish API secrets, session secrets or Turnstile Secret Keys.

\- Do not expose ComfyUI port `8188` directly to the internet.

\- Use HTTPS and a properly configured reverse proxy for public access.

\- Review rate limits and storage limits before public deployment.



\## Important Notes



\- AI models and generated media are not included in this repository.

\- Generation performance depends on available hardware, VRAM, models and ComfyUI configuration.

\- Public access requires the gateway machine to remain online and reachable.

\- Temporary Cloudflare Quick Tunnels are intended for testing, not permanent production hosting.



\## Contributing



Contributions, suggestions and improvements are welcome.



1\. Fork the repository.

2\. Create a feature branch.

3\. Make your changes.

4\. Test the application.

5\. Submit a pull request.



\## Author



\*\*Rohit Sharma\*\*



GitHub: \[@Rohitdacoder](https://github.com/Rohitdacoder)



\---



\*Built with React, Node.js and ComfyUI.\*

