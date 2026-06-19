"""
🔐 Brute Force Attack Simulator - Backend Server
==================================================
A Flask-based backend that powers an educational brute-force attack simulator.
This application demonstrates password security concepts in a safe, controlled environment.

DISCLAIMER: This tool is for educational purposes only. It simulates attacks
against its own internal accounts and does NOT target external systems.
"""

import time
import json
import string
import itertools
import threading
from datetime import datetime, timedelta
from flask import Flask, render_template, jsonify, request
from flask_cors import CORS
import bcrypt

# ============================================================
# CONFIGURATION
# ============================================================

class Config:
    """Application configuration variables."""
    SECRET_KEY = "brute-force-simulator-educational-only"
    
    # Rate limiting
    RATE_LIMIT_DELAY = 1.0          # Seconds between allowed attempts
    MAX_FAILED_ATTEMPTS = 10        # Lock account after this many failures
    LOCKOUT_DURATION = 10           # Lockout duration in seconds
    
    # Simulation
    DEFAULT_SIM_SPEED = 0           # Insta-crack (No delay)
    MIN_SIM_SPEED = 0               # Absolute maximum speed
    MAX_SIM_SPEED = 2.0             # Slowest simulation speed
    
    # Password presets by strength level
    PASSWORD_PRESETS = {
        "weak": ["pass", "1234", "abc", "test", "admin", "qwer", "0000"],
        "medium": ["hello1", "pass12", "admin7", "test99", "abc123", "sun42k"],
        "strong": ["Xk9#mPq2", "R4v$nL8w", "Zy7!cB3f", "Hw5@jN1x", "Qp6&dT9s"]
    }
    
    # Character sets for brute-force generation
    CHARSET_ALPHA_LOWER = string.ascii_lowercase
    CHARSET_ALPHA_UPPER = string.ascii_uppercase
    CHARSET_DIGITS = string.digits
    CHARSET_SPECIAL = "!@#$%&*"


# ============================================================
# APPLICATION SETUP
# ============================================================

app = Flask(__name__)
app.config.from_object(Config)
CORS(app)


# ============================================================
# IN-MEMORY STATE
# ============================================================

class SimulatorState:
    """Manages all mutable state for the simulator."""
    
    def __init__(self):
        self.reset()
    
    def reset(self):
        """Reset all state to initial values."""
        self.account = None                  # Current account dict
        self.simulation_running = False
        self.simulation_paused = False
        self.simulation_thread = None
        
        # Metrics
        self.total_attempts = 0
        self.failed_attempts = 0
        self.successful_attempts = 0
        self.lockouts_triggered = 0
        self.current_failed_streak = 0
        
        # Timing
        self.start_time = None
        self.crack_time = None
        
        # Lock state
        self.locked_until = None
        
        # Live feed
        self.attempt_log = []                # List of attempt dicts
        self.current_attempt = None          # Current password being tried
        self.status = "idle"                 # idle, running, paused, locked, cracked
        
        # Chart data
        self.attempts_timeline = []          # (timestamp_offset, cumulative_attempts)
        
        # Simulation config
        self.sim_speed = Config.DEFAULT_SIM_SPEED
        self.password_strength = "weak"
        self.charset_mode = "both"           # alpha, numeric, both


state = SimulatorState()
state_lock = threading.Lock()


# ============================================================
# HELPER FUNCTIONS
# ============================================================

def hash_password(password: str) -> bytes:
    """Hash a password using bcrypt."""
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt())


def verify_password(password: str, hashed: bytes) -> bool:
    """Verify a password against its bcrypt hash."""
    return bcrypt.checkpw(password.encode("utf-8"), hashed)


def calculate_password_strength(password: str) -> dict:
    """Analyze password strength and return a detailed breakdown."""
    score = 0
    feedback = []
    
    # Length scoring
    length = len(password)
    if length >= 8:
        score += 25
    elif length >= 6:
        score += 15
    elif length >= 4:
        score += 5
    
    if length < 4:
        feedback.append("Too short — use at least 8 characters")
    
    # Character diversity
    has_lower = any(c in string.ascii_lowercase for c in password)
    has_upper = any(c in string.ascii_uppercase for c in password)
    has_digit = any(c in string.digits for c in password)
    has_special = any(c in string.punctuation for c in password)
    
    diversity = sum([has_lower, has_upper, has_digit, has_special])
    score += diversity * 20
    
    if not has_upper:
        feedback.append("Add uppercase letters")
    if not has_digit:
        feedback.append("Add numbers")
    if not has_special:
        feedback.append("Add special characters (!@#$%)")
    
    # Common password penalty
    common = ["password", "123456", "admin", "qwerty", "letmein", "welcome",
              "1234", "pass", "test", "abc123", "0000"]
    if password.lower() in common:
        score = max(score - 40, 5)
        feedback.append("This is a commonly used password")
    
    # Determine level
    if score >= 75:
        level = "strong"
    elif score >= 45:
        level = "medium"
    else:
        level = "weak"
    
    return {
        "score": min(score, 100),
        "level": level,
        "length": length,
        "has_lower": has_lower,
        "has_upper": has_upper,
        "has_digit": has_digit,
        "has_special": has_special,
        "feedback": feedback
    }


def generate_bruteforce_candidates(password: str):
    """
    Generate brute-force password candidates.
    Strategy adapts based on target password characteristics or user choice.
    """
    # Determine charset based on mode
    charset = ""
    mode = state.charset_mode
    
    if mode == "alpha":
        charset = Config.CHARSET_ALPHA_LOWER + Config.CHARSET_ALPHA_UPPER
    elif mode == "numeric":
        charset = Config.CHARSET_DIGITS
    else:
        # "both" or fallback
        charset = Config.CHARSET_ALPHA_LOWER + Config.CHARSET_ALPHA_UPPER + Config.CHARSET_DIGITS
    
    if not charset:
        charset = Config.CHARSET_ALPHA_LOWER + Config.CHARSET_DIGITS
    
    target_len = len(password)
    
    # Generate candidates of increasing length up to target length
    for length in range(1, target_len + 1):
        for combo in itertools.product(charset, repeat=length):
            yield "".join(combo)


def check_lockout() -> dict:
    """Check if account is currently locked out. Returns lock info."""
    if state.locked_until:
        now = datetime.now()
        if now < state.locked_until:
            remaining = (state.locked_until - now).total_seconds()
            return {"locked": True, "remaining": round(remaining, 1)}
        else:
            # Lockout expired
            state.locked_until = None
            state.current_failed_streak = 0
            state.status = "running" if state.simulation_running else "idle"
    return {"locked": False, "remaining": 0}


def attempt_login(password_guess: str) -> dict:
    """
    Attempt a login with the given password.
    Enforces rate limiting and account lockout.
    """
    if not state.account:
        return {"success": False, "error": "No account configured"}
    
    # Fast flags
    is_insta = state.sim_speed <= 0
    super_high_speed = state.sim_speed <= 0.0000001
    high_speed = state.sim_speed <= 0.005
    
    # Check lockout - Only periodically at high speed
    if not is_insta or (state.total_attempts % 1000000 == 0):
        lock_info = check_lockout()
        if lock_info["locked"]:
            return {
                "success": False,
                "status": "locked",
                "message": f"Account locked. {lock_info['remaining']}s remaining",
                "remaining": lock_info["remaining"]
            }
    
    is_correct = (password_guess == state.account.get("plaintext"))
    
    # Update metrics
    state.total_attempts += 1
    
    # Determine logging
    if super_high_speed:
        should_log = (state.total_attempts % 10000000 == 0) or is_correct
    else:
        should_log = not high_speed or (state.total_attempts % 50 == 0) or is_correct
    
    elapsed = 0
    if should_log:
        elapsed = (datetime.now() - state.start_time).total_seconds() if state.start_time else 0
        state.attempts_timeline.append({
            "time": round(elapsed, 1),
            "attempts": state.total_attempts
        })
        if len(state.attempts_timeline) > 100:
            state.attempts_timeline.pop(0)
    
    if is_correct:
        if not elapsed:
            elapsed = (datetime.now() - state.start_time).total_seconds() if state.start_time else 0
        state.successful_attempts += 1
        state.current_failed_streak = 0
        state.crack_time = elapsed
        state.status = "cracked"
        
        result = {
            "success": True,
            "status": "cracked",
            "message": "Password cracked!",
            "attempt_number": state.total_attempts,
            "time_elapsed": round(elapsed, 2)
        }
    else:
        state.failed_attempts += 1
        state.current_failed_streak += 1
        
        if state.current_failed_streak >= Config.MAX_FAILED_ATTEMPTS:
            state.locked_until = datetime.now() + timedelta(seconds=Config.LOCKOUT_DURATION)
            state.lockouts_triggered += 1
            state.status = "locked"
            
            result = {
                "success": False,
                "status": "locked",
                "message": f"Account locked",
                "attempt_number": state.total_attempts,
                "time_elapsed": 0,
                "remaining": Config.LOCKOUT_DURATION
            }
        else:
            result = {
                "success": False,
                "status": "failed",
                "message": f"Incorrect password",
                "attempt_number": state.total_attempts,
                "time_elapsed": 0
            }
    
    # Add to attempt log (thinned for high speed)
    if should_log:
        log_entry = {
            "password": password_guess,
            "result": result["status"],
            "attempt": state.total_attempts,
            "time": round(elapsed, 2)
        }
        state.attempt_log.append(log_entry)
        if len(state.attempt_log) > 200:
            state.attempt_log = state.attempt_log[-200:]
    
    state.current_attempt = password_guess
    
    return result


def simulation_worker():
    """
    Background worker that runs the brute-force simulation.
    Generates candidate passwords and attempts them sequentially.
    """
    if not state.account:
        return
    
    target_password = state.account["plaintext"]
    state.start_time = datetime.now()
    state.status = "running"
    
    candidates = generate_bruteforce_candidates(target_password)
    
    is_insta = state.sim_speed <= 0
    batch_size = 1
    if is_insta:
        batch_size = 1000000 # Reduced from 100M to 1M for better UI sync
    elif state.sim_speed <= 0.00000001:
        batch_size = 1000000 # Reduced for better UI sync
    elif state.sim_speed <= 0.0000001:
        batch_size = 500000
    elif state.sim_speed <= 0.000001:
        batch_size = 50000
    elif state.sim_speed <= 0.00001:
        batch_size = 5000
    elif state.sim_speed <= 0.0001:
        batch_size = 1000
    elif state.sim_speed < 0.001:
        batch_size = 100
    elif state.sim_speed < 0.01:
        batch_size = 10
        
    count = 0
    for candidate in candidates:
        count += 1
        
        # INSTA-CRACK FAST PATH
        if is_insta:
            if candidate == target_password:
                attempt_login(candidate)
                state.simulation_running = False
                state.status = "cracked"
                return
            
            # Periodic status check and metric update to keep UI alive
            if count % batch_size == 0:
                if not state.simulation_running:
                    state.status = "idle"
                    return
                
                # Check for pause/lockout
                while state.simulation_paused:
                    if not state.simulation_running:
                        state.status = "idle"
                        return
                    time.sleep(0.05)
                
                lock_info = check_lockout()
                if lock_info["locked"]:
                    state.status = "locked"
                    while lock_info["locked"]:
                        if not state.simulation_running:
                            state.status = "idle"
                            return
                        time.sleep(0.1)
                        lock_info = check_lockout()
                
                # SYNC ALL METRICS
                state.total_attempts = count
                state.failed_attempts = count # In insta-path, count is failures until target
                state.current_attempt = candidate
                state.status = "running"
            continue

        # NORMAL PATH (respects speed and calls full attempt_login)
        # Check if simulation was stopped
        if not state.simulation_running:
            state.status = "idle"
            return
        
        # Periodic checks for pause and lockout (less frequent at high speed)
        if count % batch_size == 0:
            # Handle pause
            while state.simulation_paused:
                if not state.simulation_running:
                    state.status = "idle"
                    return
                time.sleep(0.05)
            
            # Handle lockout wait
            lock_info = check_lockout()
            while lock_info["locked"]:
                if not state.simulation_running:
                    state.status = "idle"
                    return
                state.status = "locked"
                time.sleep(0.1)
                lock_info = check_lockout()
            
            state.status = "running"
        
        # Attempt login
        result = attempt_login(candidate)
        
        if result.get("success"):
            state.simulation_running = False
            state.status = "cracked"
            return
        
        # Respect simulation speed
        if state.sim_speed > 0:
            if batch_size > 1:
                if count % batch_size == 0:
                    time.sleep(state.sim_speed * batch_size)
            else:
                time.sleep(state.sim_speed)
    
    # Exhausted all candidates
    state.simulation_running = False
    state.status = "exhausted"


# ============================================================
# ROUTES
# ============================================================

@app.route("/")
def index():
    """Serve the main dashboard page."""
    return render_template("index.html")


@app.route("/api/setup", methods=["POST"])
def setup_account():
    """
    Create or configure the internal test account.
    Accepts: { "username": str, "password": str }
    """
    data = request.get_json()
    
    if not data:
        return jsonify({"error": "No data provided"}), 400
    
    username = data.get("username", "admin")
    password = data.get("password", "")
    
    if not password:
        return jsonify({"error": "Password is required"}), 400
    
    if len(password) > 10:
        return jsonify({"error": "For simulation purposes, password must be 10 chars or less"}), 400
    
    # Reset state for new account
    state.reset()
    state.charset_mode = data.get("charset_mode", "both")
    
    # Create account
    password_hash = hash_password(password)
    strength = calculate_password_strength(password)
    
    state.account = {
        "username": username,
        "password_hash": password_hash,
        "plaintext": password,  # Stored for simulation candidate generation
        "strength": strength
    }
    
    return jsonify({
        "success": True,
        "message": f"Account '{username}' created",
        "strength": strength
    })


@app.route("/api/preset", methods=["POST"])
def use_preset():
    """
    Set up an account with a preset password of the chosen strength.
    Accepts: { "strength": "weak"|"medium"|"strong" }
    """
    data = request.get_json()
    strength = data.get("strength", "weak")
    
    import random
    presets = Config.PASSWORD_PRESETS.get(strength, Config.PASSWORD_PRESETS["weak"])
    password = random.choice(presets)
    
    # Reset state
    state.reset()
    state.charset_mode = data.get("charset_mode", "both")
    
    password_hash = hash_password(password)
    strength_info = calculate_password_strength(password)
    
    state.account = {
        "username": "admin",
        "password_hash": password_hash,
        "plaintext": password,
        "strength": strength_info
    }
    state.password_strength = strength
    
    return jsonify({
        "success": True,
        "message": f"Account created with {strength} password",
        "password_hint": f"{'*' * len(password)} ({len(password)} chars)",
        "strength": strength_info
    })


@app.route("/api/strength", methods=["POST"])
def check_strength():
    """Check the strength of a given password."""
    data = request.get_json()
    password = data.get("password", "")
    
    if not password:
        return jsonify({"error": "Password required"}), 400
    
    strength = calculate_password_strength(password)
    return jsonify(strength)


@app.route("/api/simulate/start", methods=["POST"])
def start_simulation():
    """Start the brute-force simulation."""
    if not state.account:
        return jsonify({"error": "No account configured. Set up an account first."}), 400
    
    if state.simulation_running:
        return jsonify({"error": "Simulation already running"}), 400
    
    # Parse optional speed
    data = request.get_json() or {}
    speed = data.get("speed", Config.DEFAULT_SIM_SPEED)
    state.sim_speed = max(Config.MIN_SIM_SPEED, min(float(speed), Config.MAX_SIM_SPEED))
    
    # Reset metrics for new run
    state.total_attempts = 0
    state.failed_attempts = 0
    state.successful_attempts = 0
    state.lockouts_triggered = 0
    state.current_failed_streak = 0
    state.locked_until = None
    state.attempt_log = []
    state.attempts_timeline = []
    state.crack_time = None
    state.current_attempt = None
    
    state.simulation_running = True
    state.simulation_paused = False
    
    # Launch simulation in background thread
    state.simulation_thread = threading.Thread(target=simulation_worker, daemon=True)
    state.simulation_thread.start()
    
    return jsonify({
        "success": True,
        "message": "Simulation started",
        "target_user": state.account["username"],
        "password_length": len(state.account["plaintext"]),
        "speed": state.sim_speed
    })


@app.route("/api/simulate/pause", methods=["POST"])
def pause_simulation():
    """Pause or resume the simulation."""
    if not state.simulation_running:
        return jsonify({"error": "No simulation running"}), 400
    
    state.simulation_paused = not state.simulation_paused
    state.status = "paused" if state.simulation_paused else "running"
    
    return jsonify({
        "success": True,
        "paused": state.simulation_paused,
        "message": "Simulation paused" if state.simulation_paused else "Simulation resumed"
    })


@app.route("/api/simulate/stop", methods=["POST"])
def stop_simulation():
    """Stop the simulation."""
    state.simulation_running = False
    state.simulation_paused = False
    state.status = "idle"
    
    return jsonify({
        "success": True,
        "message": "Simulation stopped"
    })


@app.route("/api/config", methods=["POST"])
def update_config():
    """
    Update simulation configuration.
    Accepts: { "max_failed_attempts": int, "lockout_duration": int }
    """
    data = request.get_json()

    if "max_failed_attempts" in data:
        val = int(data["max_failed_attempts"])
        if 1 <= val <= 10000000:
            Config.MAX_FAILED_ATTEMPTS = val

    if "lockout_duration" in data:
        val = int(data["lockout_duration"])
        if 1 <= val <= 300:
            Config.LOCKOUT_DURATION = val

    return jsonify({
        "success": True,
        "max_failed_attempts": Config.MAX_FAILED_ATTEMPTS,
        "lockout_duration": Config.LOCKOUT_DURATION,
        "message": f"Config updated: lockout after {Config.MAX_FAILED_ATTEMPTS} fails, {Config.LOCKOUT_DURATION}s lock"
    })


@app.route("/api/simulate/speed", methods=["POST"])
def set_speed():
    """Adjust simulation speed."""
    data = request.get_json()
    speed = data.get("speed", Config.DEFAULT_SIM_SPEED)
    state.sim_speed = max(Config.MIN_SIM_SPEED, min(float(speed), Config.MAX_SIM_SPEED))
    
    return jsonify({
        "success": True,
        "speed": state.sim_speed,
        "message": f"Speed set to {state.sim_speed}s per attempt"
    })


@app.route("/api/status", methods=["GET"])
def get_status():
    """
    Get real-time status of the simulation.
    Polled by the frontend to update the dashboard.
    """
    elapsed = 0
    if state.start_time:
        elapsed = (datetime.now() - state.start_time).total_seconds()
    
    lock_info = check_lockout()
    
    # Last N attempts for live feed
    recent_attempts = state.attempt_log[-30:] if state.attempt_log else []
    
    return jsonify({
        "status": state.status,
        "simulation_running": state.simulation_running,
        "simulation_paused": state.simulation_paused,
        "current_attempt": state.current_attempt,
        "metrics": {
            "total_attempts": state.total_attempts,
            "failed_attempts": state.failed_attempts,
            "successful_attempts": state.successful_attempts,
            "lockouts_triggered": state.lockouts_triggered,
            "failed_streak": state.current_failed_streak,
            "max_before_lockout": Config.MAX_FAILED_ATTEMPTS,
            "time_elapsed": round(elapsed, 2),
            "crack_time": state.crack_time
        },
        "lock_info": lock_info,
        "recent_attempts": recent_attempts,
        "timeline": state.attempts_timeline[-100:],
        "account_info": {
            "username": state.account["username"] if state.account else None,
            "password_length": len(state.account["plaintext"]) if state.account else 0,
            "strength": state.account["strength"] if state.account else None,
            "cracked_password": state.account["plaintext"] if (state.account and state.status == "cracked") else None
        },
        "speed": state.sim_speed
    })


@app.route("/api/reset", methods=["POST"])
def reset_system():
    """Full system reset."""
    state.simulation_running = False
    time.sleep(0.3)  # Give simulation thread time to exit
    state.reset()
    
    return jsonify({
        "success": True,
        "message": "System fully reset"
    })


@app.route("/api/export", methods=["GET"])
def export_results():
    """Export simulation results as JSON."""
    elapsed = 0
    if state.start_time:
        elapsed = (datetime.now() - state.start_time).total_seconds()
    
    export_data = {
        "export_timestamp": datetime.now().isoformat(),
        "simulator": "Brute Force Attack Simulator (Educational)",
        "account": {
            "username": state.account["username"] if state.account else None,
            "password_strength": state.account["strength"]["level"] if state.account else None,
            "password_length": len(state.account["plaintext"]) if state.account else 0
        },
        "results": {
            "status": state.status,
            "total_attempts": state.total_attempts,
            "failed_attempts": state.failed_attempts,
            "successful_attempts": state.successful_attempts,
            "lockouts_triggered": state.lockouts_triggered,
            "total_time_seconds": round(elapsed, 2),
            "crack_time_seconds": state.crack_time
        },
        "timeline": state.attempts_timeline,
        "attempt_log": state.attempt_log,
        "configuration": {
            "rate_limit_delay": Config.RATE_LIMIT_DELAY,
            "max_failed_attempts": Config.MAX_FAILED_ATTEMPTS,
            "lockout_duration": Config.LOCKOUT_DURATION,
            "simulation_speed": state.sim_speed
        }
    }
    
    return jsonify(export_data)


@app.route("/api/manual-login", methods=["POST"])
def manual_login():
    """
    Manual login attempt — allows the user to try logging in themselves.
    """
    if not state.account:
        return jsonify({"error": "No account configured"}), 400
    
    data = request.get_json()
    username = data.get("username", "")
    password = data.get("password", "")
    
    if not username or not password:
        return jsonify({"error": "Username and password required"}), 400
    
    if username != state.account["username"]:
        return jsonify({"success": False, "message": "Invalid username"}), 401
    
    # Initialize start_time if not set
    if not state.start_time:
        state.start_time = datetime.now()
    
    result = attempt_login(password)
    return jsonify(result)


# ============================================================
# ENTRY POINT
# ============================================================

if __name__ == "__main__":
    print("\n" + "=" * 60)
    print("🔐 Brute Force Attack Simulator (Educational & Safe)")
    print("=" * 60)
    print("⚠️  This tool is for EDUCATIONAL PURPOSES ONLY.")
    print("🌐 Open http://127.0.0.1:5002 in your browser")
    print("=" * 60 + "\n")
    
    app.run(debug=True, host="127.0.0.1", port=5002)
