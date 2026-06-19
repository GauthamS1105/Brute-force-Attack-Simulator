# 🔐 Brute Force Attack Simulator (Educational & Safe)

> A production-grade, interactive web application that demonstrates how brute-force login attacks work — and how to defend against them — in a fully controlled local environment.

[![Python](https://img.shields.io/badge/Python-3.9+-3776AB?logo=python&logoColor=white)](https://python.org)
[![Flask](https://img.shields.io/badge/Flask-3.x-000000?logo=flask)](https://flask.palletsprojects.com)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Purpose](https://img.shields.io/badge/Purpose-Educational-blue.svg)](#)

---

## 📸 Screenshots

| Dashboard | Attack in Progress | Password Cracked |
|-----------|-------------------|-------------------|
| *Dark mode dashboard* | *Live terminal & charts* | *Success state with metrics* |

---

## ✨ Features

### Core Simulation
- **Real-time brute-force simulation** with sequential password generation using alphanumeric + special characters
- **Three difficulty presets** — Weak, Medium, and Strong passwords
- **Custom password input** with live strength analysis
- **Animated typing visualization** showing each password attempt being typed into the target login form

### Defense Mechanisms
- **Rate limiting** — configurable delay between attempts
- **Account lockout** — automatic lock after 18 consecutive failures
- **Temporary lock timer** — 60-second cooldown with live countdown
- **Auto-reset** on successful authentication

### Interactive Dashboard
- **Dark/Light mode** toggle with smooth transitions
- **Glassmorphism UI** with modern card-based layout
- **Live attack terminal** with scrolling password attempts
- **Animated progress bar** tracking lockout threshold
- **Toast notifications** for all system events

### Real-Time Visualizations (Chart.js)
- 📈 **Line chart** — Cumulative attempts over time
- 🍩 **Doughnut chart** — Success vs failure vs lockouts
- 📊 **Bar chart** — Password strength vs crack time comparison

### Controls
- ▶ Start / ⏸ Pause / ⏹ Stop simulation
- 🔄 Full system reset
- ⚡ Adjustable simulation speed (0.05s – 1.5s per attempt)
- 📥 Export results as JSON
- 🔑 Manual login testing

---

## 🏗️ Architecture

```
┌──────────────────────────────────────────────────┐
│                   Browser (Frontend)              │
│  ┌──────────┐  ┌──────────┐  ┌────────────────┐ │
│  │ Controls  │  │ Terminal │  │  Chart.js       │ │
│  │ Panel     │  │ Feed     │  │  Visualizations │ │
│  └─────┬────┘  └─────┬────┘  └───────┬────────┘ │
│        │              │               │           │
│        └──────────────┼───────────────┘           │
│                       │ AJAX Polling (400ms)      │
└───────────────────────┼──────────────────────────┘
                        │
┌───────────────────────┼──────────────────────────┐
│              Flask Server (Backend)               │
│                       │                           │
│  ┌────────────────────┼────────────────────────┐ │
│  │            REST API Endpoints                │ │
│  │  /api/setup  /api/simulate/*  /api/status   │ │
│  └────────────────────┼────────────────────────┘ │
│                       │                           │
│  ┌────────────────────┼────────────────────────┐ │
│  │         Simulation Engine (Thread)           │ │
│  │  • Password candidate generator             │ │
│  │  • bcrypt verification                      │ │
│  │  • Rate limiting & lockout logic            │ │
│  └─────────────────────────────────────────────┘ │
│                                                   │
│  ┌─────────────────────────────────────────────┐ │
│  │         In-Memory State Management           │ │
│  │  • Account credentials (hashed)             │ │
│  │  • Metrics & timeline data                  │ │
│  │  • Attempt logs                             │ │
│  └─────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────┘
```

---

## 🔒 Security Concepts Explained

### Brute-Force Attack
A brute-force attack systematically tries every possible password combination until the correct one is found. This simulator generates candidates using the character set matching the target password's composition (lowercase, uppercase, digits, special chars), starting from length 1 up to the target length.

**Key takeaway:** Longer passwords with mixed character types create exponentially more combinations, making brute-force infeasible.

### Rate Limiting
Rate limiting restricts how frequently login attempts can be made. This simulator enforces a configurable delay between each attempt, slowing down attackers significantly.

**Key takeaway:** Even a 1-second delay per attempt turns a 1-minute crack into hours or days.

### Account Lockout
After a threshold of consecutive failed attempts (18 in this simulator), the account is temporarily locked for 60 seconds. This is one of the most effective defenses against brute-force attacks.

**Key takeaway:** Lockout policies force attackers to wait, making automated attacks impractical.

### Password Hashing (bcrypt)
All passwords are stored as bcrypt hashes, never in plaintext. bcrypt is deliberately slow and includes a salt, making rainbow table attacks and GPU acceleration difficult.

---

## 🚀 Setup Instructions

### Prerequisites
- Python 3.9 or higher
- pip (Python package manager)

### Installation

```bash
# 1. Clone the repository
git clone <repository-url>
cd brute-anti

# 2. Create a virtual environment (recommended)
python3 -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

# 3. Install dependencies
pip install -r requirements.txt

# 4. Run the application
python app.py
```

### Access
Open your browser and navigate to:
```
http://127.0.0.1:5000
```

---

## 📁 Project Structure

```
brute-anti/
├── app.py                 # Flask backend — API, simulation engine, state management
├── requirements.txt       # Python dependencies
├── README.md              # This file
├── templates/
│   └── index.html         # Main dashboard template
└── static/
    ├── style.css          # Complete design system — dark/light themes, animations
    └── script.js          # Frontend controller — polling, charts, UI interactions
```

---

## 🎓 Educational Use

This project is designed for:
- **Cybersecurity students** learning about authentication attacks
- **Developers** understanding why password policies matter
- **Portfolio projects** demonstrating full-stack + security knowledge
- **Workshops** and classroom demonstrations

---

## ⚠️ Disclaimer

This tool is strictly for **educational purposes**. It:
- Only targets its own internal, in-memory accounts
- Does NOT accept external system targets
- Does NOT perform real credential cracking against live services
- Runs entirely on localhost

**Do not use this knowledge to attack real systems.** Unauthorized access to computer systems is illegal.

---

## 📝 Resume-Ready Description

> Designed and built a production-grade brute-force attack simulator using Flask, vanilla JavaScript, and Chart.js. The application features real-time password cracking visualization, bcrypt-based authentication, defensive mechanisms (rate limiting, account lockout), and an interactive cybersecurity dashboard with dark/light mode, glassmorphism UI, and live Chart.js visualizations. Demonstrates deep understanding of authentication security, full-stack development, and modern UI/UX design.

---

## 📄 License

MIT License — See [LICENSE](LICENSE) for details.
