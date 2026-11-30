import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import SnohLogo from '../logo/Snoh Favicon without bg.png';
import SnohAiLogo from '../logo/SnohAI logo withut bg.png';
import { setAccessToken } from '../auth/axiosInstance';
import socket from "../socket";
import { jwtDecode } from "jwt-decode";
import {
    Smartphone,
    Mail,
    KeyRound,
    Key,
    ShieldCheck,
    ChevronRight,
    ArrowLeft,
    ArrowRight,
    Eye,
    EyeOff,
    Check,
    CheckCircle2,
    MinusCircle,
    Copy,
    Lock,
    Laptop,
    Tablet,
    AlertTriangle,
    LogOut,
    Globe,
    Clock,
    X
} from 'lucide-react';

const API_URL = process.env.REACT_APP_API_URL;

export default function LoginPage() {
    const [email, setEmail] = useState('');
    const [decodedEmail, setDecodedEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState('');
    const [agree, setAgree] = useState(false);
    const [loading, setLoading] = useState(true);
    const [copiedKey, setCopiedKey] = useState(false);
    const [copiedCodes, setCopiedCodes] = useState(false);

    // 2FA States
    const [is2faStep, setIs2faStep] = useState(false);
    const [is2faSetup, setIs2faSetup] = useState(false);
    const [twofaSubView, setTwofaSubView] = useState('verify'); // 'verify' | 'choose_method'
    const [qrCode, setQrCode] = useState('');
    const [manualSecret, setManualSecret] = useState('');
    const [pendingToken, setPendingToken] = useState('');

    // Verification Inputs & Method selection
    const [authMethod, setAuthMethod] = useState('otp'); // 'otp' | 'key' | 'backup' | 'email'
    const [otpCode, setOtpCode] = useState('');
    const [secretKeyInput, setSecretKeyInput] = useState('');
    const [backupCodeInput, setBackupCodeInput] = useState('');

    // Email OTP states
    const [emailOtpInput, setEmailOtpInput] = useState('');
    const [isSendingEmailOtp, setIsSendingEmailOtp] = useState(false);
    const [emailOtpSent, setEmailOtpSent] = useState(false);
    const [emailOtpSuccessMsg, setEmailOtpSuccessMsg] = useState('');

    // Backup codes modal
    const [backupCodesList, setBackupCodesList] = useState([]);
    const [showBackupModal, setShowBackupModal] = useState(false);
    const [savedLoginData, setSavedLoginData] = useState(null);

    // 🔒 Pre-2FA Device Limit Conflict States
    const [deviceConflict, setDeviceConflict] = useState(null);
    const [isResolvingConflict, setIsResolvingConflict] = useState(false);

    // ⏳ 3-Failed-Attempts Lockout & Timer States
    const [isLocked, setIsLocked] = useState(false);
    const [lockoutTimer, setLockoutTimer] = useState(0);
    const [attemptsLeft, setAttemptsLeft] = useState(null);

    // 🔑 Reset Password Modal States (Authenticator TOTP only)
    const [showResetModal, setShowResetModal] = useState(false);
    const [resetStep, setResetStep] = useState(1); // 1: Authenticator Code, 2: New & Confirm Password
    const [resetEmail, setResetEmail] = useState('');
    const [resetOtp, setResetOtp] = useState('');
    const [resetNewPassword, setResetNewPassword] = useState('');
    const [resetConfirmPassword, setResetConfirmPassword] = useState('');
    const [showResetNewPassword, setShowResetNewPassword] = useState(false);
    const [showResetConfirmPassword, setShowResetConfirmPassword] = useState(false);
    const [resetLoading, setResetLoading] = useState(false);
    const [resetError, setResetError] = useState('');
    const [resetToken, setResetToken] = useState('');
    const [resetSuccessBanner, setResetSuccessBanner] = useState('');

    const [resetPasswordChecks, setResetPasswordChecks] = useState({
        length: false,
        case: false,
        number: false,
        special: false,
        sequence: false,
        repeat: false,
        emailPart: false,
    });

    const containsEmailSequence = (passwordStr, emailStr) => {
        if (!emailStr || !passwordStr) return false;

        const emailName = emailStr.split("@")[0].toLowerCase();
        const pass = passwordStr.toLowerCase();

        // agar email name 3 se chota hai to direct match check
        if (emailName.length < 3) {
            return pass.includes(emailName);
        }

        // email name ke 3 letter ke sequence check karenge
        for (let i = 0; i <= emailName.length - 3; i++) {
            const part = emailName.substring(i, i + 3);
            if (pass.includes(part)) {
                return true;
            }
        }

        return false;
    };

    const checkResetPasswordStrength = (pass, targetEmailStr) => {
        if (!pass) {
            setResetPasswordChecks({
                length: false,
                case: false,
                number: false,
                special: false,
                sequence: false,
                repeat: false,
                emailPart: false,
            });
            return;
        }

        const hasLength = pass.length >= 12;
        const hasLower = /[a-z]/.test(pass);
        const hasUpper = /[A-Z]/.test(pass);
        const hasCase = hasLower && hasUpper;
        const hasNumber = /\d/.test(pass);
        const hasSpecial = /[@$!%*?&^#()[\]{}\-_=+|;:'",.<>\/\\`~]/.test(pass);

        // sequence detect (e.g. abc, 123)
        const sequences = [
            "abcdefghijklmnopqrstuvwxyz",
            "0123456789"
        ];

        let hasSequence = false;
        sequences.forEach(seq => {
            for (let i = 0; i < seq.length - 2; i++) {
                const part = seq.substring(i, i + 3);
                if (pass.toLowerCase().includes(part)) {
                    hasSequence = true;
                }
            }
        });

        // repeated characters (e.g. aaa, 111)
        const repeated = /(.)\1{2,}/.test(pass);

        const currentEmail = targetEmailStr || resetEmail || decodedEmail || email || localStorage.getItem("savedEmail") || "";
        const emailSequence = containsEmailSequence(pass, currentEmail);

        setResetPasswordChecks({
            length: hasLength,
            case: hasCase,
            number: hasNumber,
            special: hasSpecial,
            sequence: !hasSequence,
            repeat: !repeated,
            emailPart: !emailSequence,
        });
    };

    const allResetPasswordChecksPassed = Object.values(resetPasswordChecks).every(Boolean);
    const passedResetChecks = Object.values(resetPasswordChecks).filter(Boolean).length;
    const resetStrengthLabel =
        passedResetChecks <= 2
            ? "Weak"
            : passedResetChecks <= 4
                ? "Fair"
                : passedResetChecks <= 6
                    ? "Good"
                    : "Strong";

    const resetPasswordRules = [
        { key: "length", label: "At least 12 characters", ok: resetPasswordChecks.length },
        { key: "case", label: "Uppercase & lowercase letters", ok: resetPasswordChecks.case },
        { key: "number", label: "At least one number", ok: resetPasswordChecks.number },
        { key: "special", label: "At least one special character", ok: resetPasswordChecks.special },
        { key: "sequence", label: "No sequential characters (e.g. abc, 123)", ok: resetPasswordChecks.sequence },
        { key: "repeat", label: "No repeated characters (e.g. aaa)", ok: resetPasswordChecks.repeat },
        { key: "emailPart", label: "No email text or word as-is", ok: resetPasswordChecks.emailPart },
    ];

    const navigate = useNavigate();
    const location = useLocation();

    const isDisabled = !password || !agree || isLocked;

    const openResetPasswordModal = () => {
        const targetEmail = decodedEmail || email || localStorage.getItem("savedEmail") || '';
        setResetEmail(targetEmail);
        setResetStep(1);
        setResetOtp('');
        setResetNewPassword('');
        setResetConfirmPassword('');
        setShowResetNewPassword(false);
        setShowResetConfirmPassword(false);
        setResetError('');
        setResetToken('');
        setResetSuccessBanner('');
        setResetPasswordChecks({
            length: false,
            case: false,
            number: false,
            special: false,
            sequence: false,
            repeat: false,
            emailPart: false,
        });
        setShowResetModal(true);
    };

    const handleVerifyResetOtp = async (e) => {
        e.preventDefault();
        const targetEmail = resetEmail || decodedEmail || email || localStorage.getItem("savedEmail");
        if (!targetEmail) {
            setResetError('Email address is missing. Please refresh and try again.');
            return;
        }
        if (!resetOtp || resetOtp.trim().length !== 6) {
            setResetError('Please enter a valid 6-digit authenticator code.');
            return;
        }

        setResetLoading(true);
        setResetError('');

        try {
            const res = await fetch(`${API_URL}/api/auth/reset-password/verify-authenticator`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: targetEmail,
                    code: resetOtp.trim(),
                }),
            });

            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.message || 'Invalid authenticator code');
            }

            setResetToken(data.resetToken);
            setResetStep(2);
            setResetError('');
        } catch (err) {
            console.error("Reset OTP verification error:", err);
            setResetError(err.message || 'Failed to verify authenticator code');
        } finally {
            setResetLoading(false);
        }
    };

    const handleCompleteResetPassword = async (e) => {
        e.preventDefault();
        if (!resetNewPassword || !resetConfirmPassword) {
            setResetError('Both password fields are required.');
            return;
        }

        if (resetNewPassword !== resetConfirmPassword) {
            setResetError('New password and confirm password do not match.');
            return;
        }

        const passwordRegex =
            /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&^#()[\]{}\-_=+|;:'",.<>\/\\`~])[A-Za-z\d@$!%*?&^#()[\]{}\-_=+|;:'",.<>\/\\`~]{12,}$/;
        if (!passwordRegex.test(resetNewPassword)) {
            setResetError(
                'Password must be 12+ characters and include uppercase, lowercase, number, and special character.'
            );
            return;
        }

        // Sequential characters check (e.g. abc, 123)
        const sequences = [
            "abcdefghijklmnopqrstuvwxyz",
            "0123456789"
        ];
        let hasSequence = false;
        sequences.forEach(seq => {
            for (let i = 0; i < seq.length - 2; i++) {
                const part = seq.substring(i, i + 3);
                if (resetNewPassword.toLowerCase().includes(part)) {
                    hasSequence = true;
                }
            }
        });
        if (hasSequence) {
            setResetError("Password cannot contain sequences like 'abc' or '123'.");
            return;
        }

        // Repeated characters check (e.g. aaa, 111)
        if (/(.)\1{2,}/.test(resetNewPassword)) {
            setResetError("Password cannot contain repeated characters (e.g. 'aaa' or '111').");
            return;
        }

        // Email / Name sequence check
        const targetEmail = resetEmail || decodedEmail || email || localStorage.getItem("savedEmail") || "";
        if (containsEmailSequence(resetNewPassword, targetEmail)) {
            setResetError("Password cannot contain parts of your email name.");
            return;
        }

        setResetLoading(true);
        setResetError('');

        try {
            const res = await fetch(`${API_URL}/api/auth/reset-password/complete`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    resetToken,
                    newPassword: resetNewPassword,
                    confirmPassword: resetConfirmPassword,
                }),
            });

            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.message || 'Failed to reset password');
            }

            // Success! Close modal and reset lockout
            setShowResetModal(false);
            setIsLocked(false);
            setLockoutTimer(0);
            setAttemptsLeft(3);
            localStorage.removeItem("loginLockoutUntil");
            if (targetEmail) {
                localStorage.removeItem(`lockout_${targetEmail}`);
            }
            setPassword('');
            setResetSuccessBanner("Password reset successfully! You can now log in with your new password.");
            setError('');
        } catch (err) {
            console.error("Complete reset password error:", err);
            setResetError(err.message || 'Failed to reset password. Please try again.');
        } finally {
            setResetLoading(false);
        }
    };

    // Check stored lockout on initial load
    useEffect(() => {
        const storedLockoutUntil = localStorage.getItem("loginLockoutUntil");
        if (storedLockoutUntil) {
            const remaining = Math.ceil((new Date(storedLockoutUntil).getTime() - Date.now()) / 1000);
            if (remaining > 0) {
                setIsLocked(true);
                setLockoutTimer(remaining);
                setAttemptsLeft(0);
            } else {
                localStorage.removeItem("loginLockoutUntil");
                setIsLocked(false);
                setLockoutTimer(0);
            }
        }
    }, []);

    // 1-second interval countdown for lockout timer
    useEffect(() => {
        let interval = null;
        if (isLocked && lockoutTimer > 0) {
            interval = setInterval(() => {
                setLockoutTimer((prev) => {
                    if (prev <= 1) {
                        setIsLocked(false);
                        localStorage.removeItem("loginLockoutUntil");
                        const currentEmail = decodedEmail || email;
                        if (currentEmail) {
                            localStorage.removeItem(`lockout_${currentEmail}`);
                        }
                        setError('');
                        return 0;
                    }
                    return prev - 1;
                });
            }, 1000);
        } else if (lockoutTimer === 0) {
            setIsLocked(false);
            localStorage.removeItem("loginLockoutUntil");
            const currentEmail = decodedEmail || email;
            if (currentEmail) {
                localStorage.removeItem(`lockout_${currentEmail}`);
            }
        }
        return () => {
            if (interval) clearInterval(interval);
        };
    }, [isLocked, lockoutTimer, decodedEmail, email]);

    const formatTimer = (seconds) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    };

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const token = params.get("username");

        if (token) {
            setLoading(true);
            fetch(`${API_URL}/api/auth/decodedToken?token=${encodeURIComponent(token)}`)
                .then(res => {
                    if (!res.ok) {
                        throw new Error("Invalid token");
                    }
                    return res.json();
                })
                .then(data => {
                    if (data && data.email) {
                        setEmail(data.email);
                        setDecodedEmail(data.email);
                        localStorage.setItem("savedEmail", data.email);

                        // 🔒 Check DB lockout status from decoded token response
                        if (data.isLocked && data.lockoutSeconds > 0) {
                            setIsLocked(true);
                            setLockoutTimer(data.lockoutSeconds);
                            setAttemptsLeft(0);
                            const lockoutEndTime = new Date(Date.now() + data.lockoutSeconds * 1000).toISOString();
                            localStorage.setItem(`lockout_${data.email}`, lockoutEndTime);
                            localStorage.setItem("loginLockoutUntil", lockoutEndTime);
                        } else {
                            // Check email-specific stored lockout in browser
                            const stored = localStorage.getItem(`lockout_${data.email}`) || localStorage.getItem("loginLockoutUntil");
                            if (stored) {
                                const rem = Math.ceil((new Date(stored).getTime() - Date.now()) / 1000);
                                if (rem > 0) {
                                    setIsLocked(true);
                                    setLockoutTimer(rem);
                                    setAttemptsLeft(0);
                                } else {
                                    localStorage.removeItem(`lockout_${data.email}`);
                                    localStorage.removeItem("loginLockoutUntil");
                                    setIsLocked(false);
                                    setLockoutTimer(0);
                                }
                            }
                            if (typeof data.attemptsLeft === 'number') {
                                setAttemptsLeft(data.attemptsLeft);
                            }
                        }
                    } else {
                        setDecodedEmail('');
                        setError(data?.error || "Invalid login link 😕");
                    }
                })
                .catch((err) => {
                    console.error("Failed to decode token", err);
                    setDecodedEmail('');
                    setError("Invalid login link 😕");
                })
                .finally(() => {
                    setLoading(false);
                });
        } else {
            setLoading(false);
            setDecodedEmail('');
        }
    }, [location.search]);

    const handleLogin = async (e) => {
        e.preventDefault();
        setError('');

        if (isLocked) {
            setError(`Account temporarily locked. Please wait ${lockoutTimer}s or contact admin.`);
            return;
        }

        const targetEmail = decodedEmail || email;
        if (!targetEmail) {
            setError('Email is required');
            return;
        }

        try {
            const response = await fetch(`${API_URL}/api/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: targetEmail, password }),
                credentials: "include"
            });

            const data = await response.json();

            if (response.ok) {
                // Clear any lockout state on successful credentials
                setIsLocked(false);
                setLockoutTimer(0);
                setAttemptsLeft(null);
                localStorage.removeItem("loginLockoutUntil");
                localStorage.removeItem(`lockout_${targetEmail}`);

                // 🔒 Device Limit Conflict Check (Pre-2FA)
                if (data.device_conflict) {
                    setDeviceConflict(data);
                    setIs2faStep(false);
                    return;
                }

                if (data.twofa_required) {
                    setPendingToken(data.pendingToken);
                    setIs2faStep(true);
                    setIs2faSetup(data.is_setup);
                    setTwofaSubView('verify');
                    setAuthMethod('otp');
                    setOtpCode('');
                    setSecretKeyInput('');
                    setBackupCodeInput('');
                    setEmailOtpInput('');
                    setEmailOtpSent(false);
                    setEmailOtpSuccessMsg('');

                    if (data.is_setup) {
                        setQrCode(data.qrCode);
                        setManualSecret(data.secret);
                    }
                    return;
                }

                completeLogin(data);
            } else {
                if (response.status === 429 || data.isLocked) {
                    const remaining = data.lockoutSeconds || 60;
                    setIsLocked(true);
                    setLockoutTimer(remaining);
                    setAttemptsLeft(0);
                    const lockoutEndTime = new Date(Date.now() + remaining * 1000).toISOString();
                    localStorage.setItem(`lockout_${targetEmail}`, lockoutEndTime);
                    localStorage.setItem("loginLockoutUntil", lockoutEndTime);
                    setError(data.message || `Account locked for ${remaining}s due to 3 failed attempts.`);
                } else {
                    if (typeof data.attemptsLeft === 'number') {
                        setAttemptsLeft(data.attemptsLeft);
                    }
                    setError(data.message || 'Incorrect password 😬');
                }
            }
        } catch (err) {
            setError('Network error. Please try again.');
        }
    };

    const handleResolveConflict = async () => {
        if (!deviceConflict?.pendingConflictToken) return;

        setError('');
        setIsResolvingConflict(true);

        try {
            const response = await fetch(`${API_URL}/api/auth/resolve-device-conflict`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ pendingConflictToken: deviceConflict.pendingConflictToken }),
                credentials: "include"
            });

            const data = await response.json();

            if (response.ok) {
                setDeviceConflict(null);
                if (data.twofa_required) {
                    setPendingToken(data.pendingToken);
                    setIs2faStep(true);
                    setIs2faSetup(data.is_setup);
                    setTwofaSubView('verify');
                    setAuthMethod('otp');
                    setOtpCode('');
                    setSecretKeyInput('');
                    setBackupCodeInput('');
                    setEmailOtpInput('');
                    setEmailOtpSent(false);
                    setEmailOtpSuccessMsg('');

                    if (data.is_setup) {
                        setQrCode(data.qrCode);
                        setManualSecret(data.secret);
                    }
                } else {
                    completeLogin(data);
                }
            } else {
                setError(data.message || 'Failed to logout previous device. Please try again.');
            }
        } catch (err) {
            setError('Network error during device conflict resolution.');
        } finally {
            setIsResolvingConflict(false);
        }
    };

    const handleSendEmailOTP = async () => {
        setError('');
        setEmailOtpSuccessMsg('');
        setIsSendingEmailOtp(true);

        try {
            const response = await fetch(`${API_URL}/api/auth/send-email-otp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ pendingToken }),
                credentials: "include"
            });

            const data = await response.json();

            if (response.ok) {
                setEmailOtpSent(true);
                setEmailOtpSuccessMsg(data.message || 'Verification code sent to your email!');
            } else {
                setError(data.message || 'Failed to send verification code to email');
            }
        } catch (err) {
            setError('Network error. Please try again.');
        } finally {
            setIsSendingEmailOtp(false);
        }
    };

    const handle2FAVerify = async (e) => {
        e.preventDefault();
        setError('');

        let payload = { pendingToken };
        if (authMethod === 'otp') {
            if (!otpCode || otpCode.trim().length === 0) {
                setError('Please enter the 6-digit Authenticator code');
                return;
            }
            payload.otp = otpCode.trim();
        } else if (authMethod === 'key') {
            if (!secretKeyInput || secretKeyInput.trim().length === 0) {
                setError('Please enter your Authenticator Secret Key');
                return;
            }
            payload.secretKey = secretKeyInput.trim();
        } else if (authMethod === 'backup') {
            if (!backupCodeInput || backupCodeInput.trim().length === 0) {
                setError('Please enter a single-use Backup Code');
                return;
            }
            payload.backupCode = backupCodeInput.trim();
        } else if (authMethod === 'email') {
            if (!emailOtpInput || emailOtpInput.trim().length === 0) {
                setError('Please enter the 6-digit Email verification code');
                return;
            }
            payload.emailOtp = emailOtpInput.trim();
        }

        try {
            const response = await fetch(`${API_URL}/api/auth/login/2fa`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                credentials: "include"
            });

            const data = await response.json();

            if (response.ok) {
                if (data.backupCodes && data.backupCodes.length > 0) {
                    setBackupCodesList(data.backupCodes);
                    setSavedLoginData(data);
                    setShowBackupModal(true);
                } else {
                    completeLogin(data);
                }
            } else {
                setError(data.message || 'Verification failed. Please try again.');
            }
        } catch (err) {
            setError('Network error. Please try again.');
        }
    };

    const completeLogin = (data) => {
        const { token, safeUser, agreementRequired } = data;

        const userWithAgreement = {
            ...safeUser,
            agreementRequired
        };

        localStorage.setItem('token', token);
        localStorage.setItem('user', JSON.stringify(userWithAgreement));
        localStorage.setItem('savedEmail', email);
        if (data.sessionId) {
            localStorage.setItem('sessionId', data.sessionId);
        }

        setAccessToken(token);

        const decoded = jwtDecode(token);
        const userId = decoded.userId;
        const sessionId = data.sessionId || decoded.sessionId;

        if (socket.connected) {
            socket.emit("join", userId);
            if (sessionId) {
                socket.emit("join_session", { userId, sessionId });
            }
        } else {
            socket.once("connect", () => {
                socket.emit("join", userId);
                if (sessionId) {
                    socket.emit("join_session", { userId, sessionId });
                }
            });
        }

        if (agreementRequired) {
            navigate('/agreement');
            return;
        }

        const qs = new URLSearchParams(location.search);
        const next = qs.get('next');

        if (next) {
            window.location.href = decodeURIComponent(next);
        } else {
            navigate('/myfolders');
        }
    };

    const copyToClipboard = (text, type) => {
        navigator.clipboard.writeText(text);
        if (type === 'key') {
            setCopiedKey(true);
            setTimeout(() => setCopiedKey(false), 2000);
        } else if (type === 'codes') {
            setCopiedCodes(true);
            setTimeout(() => setCopiedCodes(false), 2000);
        }
    };

    const resetToLogin = () => {
        setIs2faStep(false);
        setIs2faSetup(false);
        setTwofaSubView('verify');
        setAuthMethod('otp');
        setPendingToken('');
        setError('');
        setEmailOtpSent(false);
        setEmailOtpSuccessMsg('');
    };

    const selectAlternativeMethod = (method) => {
        setAuthMethod(method);
        setTwofaSubView('verify');
        setError('');
        setEmailOtpSuccessMsg('');
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-4 font-sans">
                <div className="bg-white border border-slate-100 rounded-2xl shadow-xl p-8 max-w-[340px] w-full flex flex-col items-center animate-in fade-in duration-200">
                    <div className="relative w-20 h-12 mx-auto mb-4 flex items-center justify-center">
                        <img src={SnohLogo} alt="Snoh Logo" className="w-11 h-11 opacity-10 absolute left-2 filter brightness-[1.2] block" />
                        <img src={SnohAiLogo} alt="SnohAI Logo" className="w-16 h-auto z-10 relative block" />
                    </div>
                    <div className="flex items-center gap-2 text-slate-600 text-xs font-medium">
                        <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                        <span>Verifying session...</span>
                    </div>
                </div>
            </div>
        );
    }

    if (!decodedEmail) {
        return (
            <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-4 font-sans">
                <div className="bg-white border border-slate-100 rounded-2xl shadow-xl px-6 py-8 max-w-[360px] w-full flex flex-col items-center animate-in fade-in slide-in-from-bottom-4 duration-300 relative text-center">
                    
                    <div className="relative w-20 h-12 mx-auto mb-3 flex items-center justify-center">
                        <img src={SnohLogo} alt="Snoh Logo" className="w-11 h-11 opacity-10 absolute left-2 filter brightness-[1.2] block" />
                        <img src={SnohAiLogo} alt="SnohAI Logo" className="w-16 h-auto z-10 relative block" />
                    </div>

                    <div className="mb-6">
                        <h1 className="text-xl font-bold text-slate-800 tracking-tight">
                            Welcome
                        </h1>
                        <div className="h-1 w-10 bg-blue-600 mx-auto mt-2 rounded-full"></div>
                        <p className="text-slate-400 text-[12px] font-medium mt-2">
                            Choose your path to get started
                        </p>
                    </div>

                    {error && (
                        <div className="w-full bg-red-50 text-red-600 border border-red-100 rounded-lg p-2.5 mb-4 text-xs text-left">
                            {error}
                        </div>
                    )}

                    <div className="flex flex-col gap-3 w-full">
                        <a
                            href="https://login.snohai.com/?product=snohdocs"
                            className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-all duration-200 shadow-sm flex items-center justify-center gap-1.5"
                        >
                            <span>Sign In</span>
                            <ArrowRight size={14} />
                        </a>
                        <a
                            href="https://customer.snohai.com/signup"
                            className="w-full py-2 bg-white text-blue-600 border border-blue-600 hover:bg-blue-50 rounded-lg text-xs font-bold transition-all duration-200 text-center"
                        >
                            Sign Up
                        </a>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <>
            <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-4 font-sans">
                <div className={`bg-white border border-slate-100 rounded-2xl shadow-xl px-5 py-6 w-full ${deviceConflict ? 'max-w-[380px]' : is2faSetup ? 'max-w-[360px]' : is2faStep && twofaSubView === 'choose_method' ? 'max-w-[360px]' : 'max-w-[340px]'} flex flex-col items-center animate-in fade-in slide-in-from-bottom-4 duration-300 relative`}>
                    
                    <div className="relative w-20 h-12 mx-auto mb-3 flex items-center justify-center">
                        <img src={SnohLogo} alt="Snoh Logo" className="w-11 h-11 opacity-10 absolute left-2 filter brightness-[1.2] block" />
                        <img src={SnohAiLogo} alt="SnohAI Logo" className="w-16 h-auto z-10 relative block" />
                    </div>

                    {/* ⏳ COMPACT LOCKOUT ALERT BANNER */}
                    {isLocked && !deviceConflict && !is2faStep && (
                        <div className="w-full bg-red-50/90 border border-red-200 rounded-lg p-2.5 mb-2.5 text-left flex flex-col gap-1.5 animate-in fade-in duration-200">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5 min-w-0">
                                    <Clock className="w-3.5 h-3.5 text-red-600 animate-pulse shrink-0" />
                                    <span className="text-[11px] font-bold text-red-800 truncate">Account Temporarily Locked</span>
                                </div>
                                <span className="px-2 py-0.5 bg-white border border-red-200 rounded text-[10.5px] font-mono font-bold text-red-600 shadow-2xs shrink-0">
                                    {formatTimer(lockoutTimer)}
                                </span>
                            </div>
                            <p className="text-[10px] text-red-600 leading-tight">
                                3 wrong password attempts. Form locked for 1 min.
                            </p>
                            <div className="pt-1.5 border-t border-red-100 flex items-center justify-between text-[9.5px]">
                                <button
                                    type="button"
                                    onClick={openResetPasswordModal}
                                    className="font-bold text-blue-600 hover:text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                    <KeyRound className="w-3 h-3" />
                                    <span>Reset Password</span>
                                </button>
                                <a
                                    href="mailto:support@snohai.com?subject=Account%20Unlock%20Request%20-%20SnohAI"
                                    className="font-medium text-slate-500 hover:text-slate-700 hover:underline inline-flex items-center gap-1"
                                >
                                    <Mail className="w-2.5 h-2.5" />
                                    <span>Contact Admin</span>
                                </a>
                            </div>
                        </div>
                    )}

                    {/* ✨ PASSWORD RESET SUCCESS BANNER */}
                    {resetSuccessBanner && !isLocked && !deviceConflict && !is2faStep && (
                        <div className="w-full bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg p-2.5 mb-2.5 text-xs text-left flex items-start gap-2 animate-in fade-in duration-200 shadow-2xs">
                            <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            <div className="flex-1 text-[11px] leading-snug">
                                <p className="font-semibold text-emerald-900">Success!</p>
                                <p className="text-emerald-700 mt-0.5">{resetSuccessBanner}</p>
                            </div>
                        </div>
                    )}

                    {error && !isLocked && (
                        <div className="w-full bg-red-50 text-red-600 border border-red-100 rounded-lg p-2 mb-3 text-xs text-left flex items-start gap-1.5">
                            <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                            <div className="flex-1">
                                <p>{error}</p>
                            </div>
                        </div>
                    )}

                    {/* 🔒 PRE-2FA DEVICE LIMIT CONFLICT VIEW */}
                    {deviceConflict && (
                        <div className="w-full flex flex-col text-left">
                            <div className="flex items-center gap-2 p-2 bg-amber-50 border border-amber-200 rounded-xl mb-3 text-amber-800">
                                <div className="p-1.5 bg-amber-100 rounded-lg shrink-0">
                                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                                </div>
                                <div>
                                    <p className="text-[11.5px] font-bold leading-tight">Device Limit Reached</p>
                                    <p className="text-[9.5px] text-amber-700 leading-tight mt-0.5">
                                        Max 1 {deviceConflict.conflict_device.device_type === 'desktop' ? 'Laptop/Desktop' : deviceConflict.conflict_device.device_type === 'tablet' ? 'Tablet' : 'Phone'} allowed at a time
                                    </p>
                                </div>
                            </div>

                            <p className="text-[11px] text-slate-600 mb-2 leading-relaxed">
                                Your account is currently active on another <strong className="text-slate-800 capitalize">{deviceConflict.conflict_device.device_type}</strong>:
                            </p>

                            <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 mb-3 space-y-1.5">
                                <div className="flex items-center gap-2 mb-1">
                                    {deviceConflict.conflict_device.device_type === 'desktop' && <Laptop className="w-4 h-4 text-blue-600 shrink-0" />}
                                    {deviceConflict.conflict_device.device_type === 'tablet' && <Tablet className="w-4 h-4 text-purple-600 shrink-0" />}
                                    {deviceConflict.conflict_device.device_type === 'mobile' && <Smartphone className="w-4 h-4 text-emerald-600 shrink-0" />}
                                    <span className="text-xs font-bold text-slate-800 truncate">
                                        {deviceConflict.conflict_device.device_name}
                                    </span>
                                </div>

                                <div className="text-[10px] text-slate-500 space-y-0.5 pl-6 border-l-2 border-slate-200 ml-2">
                                    <p className="flex items-center gap-1.5">
                                        <span className="font-semibold text-slate-700">OS & Browser:</span>
                                        <span>{deviceConflict.conflict_device.os_name} • {deviceConflict.conflict_device.browser_name}</span>
                                    </p>
                                    <p className="flex items-center gap-1.5">
                                        <span className="font-semibold text-slate-700">IP Address:</span>
                                        <span>{deviceConflict.conflict_device.ip_address}</span>
                                    </p>
                                    {deviceConflict.conflict_device.logged_in_at && (
                                        <p className="flex items-center gap-1.5">
                                            <span className="font-semibold text-slate-700">Logged In:</span>
                                            <span>{new Date(deviceConflict.conflict_device.logged_in_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                        </p>
                                    )}
                                </div>
                            </div>

                            <p className="text-[10px] text-slate-500 mb-3 italic">
                                To sign in on this device, you must log out your previous session first.
                            </p>

                            <div className="flex flex-col gap-2 w-full">
                                <button
                                    type="button"
                                    onClick={handleResolveConflict}
                                    disabled={isResolvingConflict}
                                    className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-all duration-200 shadow-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                    {isResolvingConflict ? (
                                        <span className="flex items-center gap-1.5">
                                            <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                                            Logging out previous device...
                                        </span>
                                    ) : (
                                        <>
                                            <LogOut size={13} />
                                            <span>Logout Previous Device & Continue to 2FA</span>
                                        </>
                                    )}
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setDeviceConflict(null)}
                                    disabled={isResolvingConflict}
                                    className="w-full py-1.5 bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 rounded-lg text-xs font-semibold transition-all duration-200 text-center cursor-pointer"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    )}

                    {/* STAGE 1: Standard Login Form */}
                    {!is2faStep && !deviceConflict && (
                        <form onSubmit={handleLogin} className="flex flex-col text-left mt-1 w-full">
                            <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1 block">Email</label>
                            <input
                                type="email"
                                placeholder="Enter your email"
                                value={email}
                                disabled
                                readOnly
                                className="w-full px-2.5 py-1.5 text-xs text-slate-800 bg-slate-100 border border-slate-200 rounded-md focus:outline-none cursor-not-allowed mb-2.5"
                            />

                            <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1 block">Password</label>
                            <div className="relative mb-1">
                                <input
                                    type={showPassword ? "text" : "password"}
                                    placeholder="Enter your password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    disabled={isLocked}
                                    required
                                    className={`w-full pl-2.5 pr-8 py-1.5 text-xs text-slate-800 rounded-md focus:outline-none transition-all placeholder:text-slate-400 ${
                                        isLocked
                                            ? 'bg-slate-100 border border-slate-200 text-slate-400 cursor-not-allowed'
                                            : 'bg-white border border-slate-200 focus:ring-1 focus:ring-blue-500 focus:border-blue-500'
                                    }`}
                                />
                                <button
                                    type="button"
                                    disabled={isLocked}
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center p-0.5 transition-colors"
                                    title={showPassword ? "Hide password" : "Show password"}
                                >
                                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                                </button>
                            </div>

                            {/* Remaining Attempts Indicator (ONLY shown when 1 or 2 attempts left after entering wrong password) */}
                            {attemptsLeft !== null && attemptsLeft > 0 && attemptsLeft < 3 && !isLocked && (
                                <p className="text-[10px] text-amber-600 font-medium mb-2 flex items-center gap-1">
                                    <span>⚠️</span> {attemptsLeft} attempt{attemptsLeft === 1 ? '' : 's'} remaining before 1-minute lockout
                                </p>
                            )}

                            <div className="flex items-center text-[11px] text-slate-600 text-left w-full mt-1.5 mb-2.5">
                                <input
                                    type="checkbox"
                                    checked={agree}
                                    onChange={() => setAgree(!agree)}
                                    disabled={isLocked}
                                    className="mr-1.5 w-3.5 h-3.5 text-blue-600 border-slate-300 rounded focus:ring-blue-500 cursor-pointer shrink-0 disabled:cursor-not-allowed"
                                />
                                <span className="whitespace-nowrap">
                                    I agree to the <span className="text-blue-600 cursor-pointer hover:underline">Terms & Policy</span>
                                </span>
                            </div>

                            <div className="text-right mb-3.5 w-full">
                                <span
                                    className="text-blue-600 cursor-pointer hover:underline text-[11px] whitespace-nowrap"
                                    onClick={openResetPasswordModal}
                                >
                                    Forgot Password?
                                </span>
                            </div>

                            <button
                                className={`w-full py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-bold transition-all duration-200 shadow-sm ${
                                    isDisabled ? 'opacity-40 cursor-not-allowed' : 'opacity-100'
                                }`}
                                disabled={isDisabled}
                            >
                                {isLocked ? `Locked (${formatTimer(lockoutTimer)})` : 'Login'}
                            </button>
                        </form>
                    )}

                    {/* STAGE 2A: First Time 2FA Setup (QR Code + 6 Digit Code) */}
                    {is2faStep && is2faSetup && (
                        <div className="w-full flex flex-col items-center text-center">
                            <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-1">
                                Microsoft Authenticator Setup
                            </h2>
                            <p className="text-[11px] text-slate-500 mb-3">
                                Scan this QR code with Microsoft Authenticator app on your phone.
                            </p>

                            {qrCode && (
                                <div className="bg-white p-2 border border-slate-200 rounded-xl shadow-inner mb-2.5">
                                    <img src={qrCode} alt="2FA Setup QR Code" className="w-36 h-36 object-contain" />
                                </div>
                            )}

                            <div className="w-full bg-slate-100 p-2 rounded-lg mb-3 flex items-center justify-between">
                                <div className="text-left overflow-hidden mr-2">
                                    <div className="text-[9px] uppercase text-slate-400 font-semibold tracking-wider">Secret Key</div>
                                    <div className="text-[11px] font-mono text-slate-700 truncate font-semibold">{manualSecret}</div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => copyToClipboard(manualSecret, 'key')}
                                    className="px-2 py-1 bg-white border border-slate-200 text-[10px] font-medium text-slate-600 rounded hover:bg-slate-50 transition-colors shrink-0"
                                >
                                    {copiedKey ? 'Copied!' : 'Copy'}
                                </button>
                            </div>

                            <form onSubmit={handle2FAVerify} className="w-full text-left">
                                <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1 block">
                                    6-Digit Authenticator Code
                                </label>
                                <input
                                    type="text"
                                    maxLength={6}
                                    placeholder="e.g. 123456"
                                    value={otpCode}
                                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                                    required
                                    autoFocus
                                    className="w-full px-2.5 py-1.5 text-center text-sm font-mono tracking-widest text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all mb-3"
                                />

                                <button
                                    type="submit"
                                    className="w-full py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-bold transition-all shadow-sm mb-2"
                                >
                                    Verify & Complete Setup
                                </button>

                                <button
                                    type="button"
                                    onClick={resetToLogin}
                                    className="w-full text-center text-[11px] text-slate-500 hover:underline"
                                >
                                    ← Back to Login
                                </button>
                            </form>
                        </div>
                    )}

                    {/* STAGE 2B: Returning 2FA Login - Method Selection ("Try another way" Screen) */}
                    {is2faStep && !is2faSetup && twofaSubView === 'choose_method' && (
                        <div className="w-full flex flex-col items-center">
                            <div className="w-9 h-9 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mb-2">
                                <ShieldCheck className="w-5 h-5" />
                            </div>
                            <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-1">
                                Choose a way to verify
                            </h2>
                            <p className="text-[11px] text-slate-500 text-center mb-3">
                                Select an alternative verification method to sign in.
                            </p>

                            <div className="w-full space-y-2 mb-3.5">
                                {/* Option 1: Authenticator Code */}
                                <button
                                    type="button"
                                    onClick={() => selectAlternativeMethod('otp')}
                                    className={`w-full flex items-center p-2.5 rounded-xl border text-left transition-all ${authMethod === 'otp' ? 'border-blue-500 bg-blue-50/40 shadow-xs' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}
                                >
                                    <div className="w-8 h-8 rounded-lg bg-blue-100/70 text-blue-600 flex items-center justify-center mr-2.5 shrink-0">
                                        <Smartphone className="w-4 h-4" />
                                    </div>
                                    <div className="flex-1 min-w-0 pr-1">
                                        <div className="text-[11px] font-bold text-slate-800 flex items-center justify-between">
                                            <span>Authenticator App</span>
                                            {authMethod === 'otp' && <span className="text-[9px] text-blue-600 bg-blue-100 px-1.5 py-0.2 rounded font-semibold">Current</span>}
                                        </div>
                                        <div className="text-[10px] text-slate-500 truncate">Enter code from Microsoft Authenticator</div>
                                    </div>
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                </button>

                                {/* Option 2: Email Verification */}
                                <button
                                    type="button"
                                    onClick={() => selectAlternativeMethod('email')}
                                    className={`w-full flex items-center p-2.5 rounded-xl border text-left transition-all ${authMethod === 'email' ? 'border-blue-500 bg-blue-50/40 shadow-xs' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}
                                >
                                    <div className="w-8 h-8 rounded-lg bg-emerald-100/70 text-emerald-600 flex items-center justify-center mr-2.5 shrink-0">
                                        <Mail className="w-4 h-4" />
                                    </div>
                                    <div className="flex-1 min-w-0 pr-1">
                                        <div className="text-[11px] font-bold text-slate-800 flex items-center justify-between">
                                            <span>Email Verification Code</span>
                                            {authMethod === 'email' && <span className="text-[9px] text-blue-600 bg-blue-100 px-1.5 py-0.2 rounded font-semibold">Current</span>}
                                        </div>
                                        <div className="text-[10px] text-slate-500 truncate">Receive 6-digit code on {email || 'registered email'}</div>
                                    </div>
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                </button>

                                {/* Option 3: Single-Use Backup Code */}
                                <button
                                    type="button"
                                    onClick={() => selectAlternativeMethod('backup')}
                                    className={`w-full flex items-center p-2.5 rounded-xl border text-left transition-all ${authMethod === 'backup' ? 'border-blue-500 bg-blue-50/40 shadow-xs' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}
                                >
                                    <div className="w-8 h-8 rounded-lg bg-amber-100/70 text-amber-600 flex items-center justify-center mr-2.5 shrink-0">
                                        <KeyRound className="w-4 h-4" />
                                    </div>
                                    <div className="flex-1 min-w-0 pr-1">
                                        <div className="text-[11px] font-bold text-slate-800 flex items-center justify-between">
                                            <span>Single-Use Backup Code</span>
                                            {authMethod === 'backup' && <span className="text-[9px] text-blue-600 bg-blue-100 px-1.5 py-0.2 rounded font-semibold">Current</span>}
                                        </div>
                                        <div className="text-[10px] text-slate-500 truncate">Use a saved emergency recovery code</div>
                                    </div>
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                </button>

                                {/* Option 4: Secret Key */}
                                <button
                                    type="button"
                                    onClick={() => selectAlternativeMethod('key')}
                                    className={`w-full flex items-center p-2.5 rounded-xl border text-left transition-all ${authMethod === 'key' ? 'border-blue-500 bg-blue-50/40 shadow-xs' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}
                                >
                                    <div className="w-8 h-8 rounded-lg bg-indigo-100/70 text-indigo-600 flex items-center justify-center mr-2.5 shrink-0">
                                        <Key className="w-4 h-4" />
                                    </div>
                                    <div className="flex-1 min-w-0 pr-1">
                                        <div className="text-[11px] font-bold text-slate-800 flex items-center justify-between">
                                            <span>Authenticator Secret Key</span>
                                            {authMethod === 'key' && <span className="text-[9px] text-blue-600 bg-blue-100 px-1.5 py-0.2 rounded font-semibold">Current</span>}
                                        </div>
                                        <div className="text-[10px] text-slate-500 truncate">Enter your manual authenticator secret key</div>
                                    </div>
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                </button>
                            </div>

                            <button
                                type="button"
                                onClick={() => setTwofaSubView('verify')}
                                className="w-full text-center text-[11px] font-medium text-slate-600 hover:text-blue-600 flex items-center justify-center gap-1 mb-2 py-1"
                            >
                                <ArrowLeft className="w-3 h-3" /> Back to verification
                            </button>

                            <button
                                type="button"
                                onClick={resetToLogin}
                                className="w-full text-center text-[11px] text-slate-400 hover:text-slate-600 hover:underline"
                            >
                                Back to Login
                            </button>
                        </div>
                    )}

                    {/* STAGE 2C: Returning 2FA Login - Verification Input Screen */}
                    {is2faStep && !is2faSetup && twofaSubView === 'verify' && (
                        <div className="w-full flex flex-col items-center text-center">
                            
                            {/* Icon & Method Header */}
                            <div className="w-9 h-9 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mb-2">
                                {authMethod === 'otp' && <Smartphone className="w-4 h-4" />}
                                {authMethod === 'email' && <Mail className="w-4 h-4" />}
                                {authMethod === 'backup' && <KeyRound className="w-4 h-4" />}
                                {authMethod === 'key' && <Key className="w-4 h-4" />}
                            </div>

                            <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-1">
                                {authMethod === 'otp' && 'Authenticator Verification'}
                                {authMethod === 'email' && 'Email Verification'}
                                {authMethod === 'backup' && 'Backup Code Verification'}
                                {authMethod === 'key' && 'Secret Key Verification'}
                            </h2>

                            <p className="text-[11px] text-slate-500 mb-3 leading-tight">
                                {authMethod === 'otp' && 'Enter the 6-digit verification code generated by your Authenticator app.'}
                                {authMethod === 'email' && 'Send and enter the 6-digit verification code sent to your email.'}
                                {authMethod === 'backup' && 'Enter one of your 10-character emergency single-use backup recovery codes.'}
                                {authMethod === 'key' && 'Enter your saved Authenticator Secret Key.'}
                            </p>

                            <form onSubmit={handle2FAVerify} className="w-full text-left">
                                {authMethod === 'otp' && (
                                    <>
                                        <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1 block">
                                            6-Digit Authenticator Code
                                        </label>
                                        <input
                                            type="text"
                                            maxLength={6}
                                            placeholder="123456"
                                            value={otpCode}
                                            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                                            required
                                            autoFocus
                                            className="w-full px-2.5 py-1.5 text-center text-sm font-mono tracking-widest text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all mb-3"
                                        />
                                    </>
                                )}

                                {authMethod === 'key' && (
                                    <>
                                        <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1 block">
                                            Authenticator Secret Key
                                        </label>
                                        <input
                                            type="text"
                                            placeholder="Enter your secret key"
                                            value={secretKeyInput}
                                            onChange={(e) => setSecretKeyInput(e.target.value)}
                                            required
                                            autoFocus
                                            className="w-full px-2.5 py-1.5 text-xs font-mono text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all mb-3"
                                        />
                                    </>
                                )}

                                {authMethod === 'backup' && (
                                    <>
                                        <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1 block">
                                            Single-Use Backup Code
                                        </label>
                                        <input
                                            type="text"
                                            placeholder="e.g. A1B2C3D4E5"
                                            value={backupCodeInput}
                                            onChange={(e) => setBackupCodeInput(e.target.value)}
                                            required
                                            autoFocus
                                            className="w-full px-2.5 py-1.5 text-center text-xs font-mono text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all mb-3"
                                        />
                                    </>
                                )}

                                {authMethod === 'email' && (
                                    <>
                                        <p className="text-[11px] text-slate-500 text-center mb-2.5">
                                            Target email: <span className="font-semibold text-slate-700">{email || 'registered email'}</span>
                                        </p>

                                        {emailOtpSuccessMsg && (
                                            <div className="w-full bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-lg p-2 mb-2.5 text-xs text-left">
                                                ✓ {emailOtpSuccessMsg}
                                            </div>
                                        )}

                                        <button
                                            type="button"
                                            disabled={isSendingEmailOtp}
                                            onClick={handleSendEmailOTP}
                                            className="w-full py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded-md text-xs font-semibold transition-all mb-3 flex items-center justify-center gap-1.5 disabled:opacity-50"
                                        >
                                            {isSendingEmailOtp ? (
                                                <span>Sending code...</span>
                                            ) : (
                                                <span>{emailOtpSent ? 'Resend Verification Code' : 'Send Code to Email'}</span>
                                            )}
                                        </button>

                                        {emailOtpSent && (
                                            <>
                                                <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1 block">
                                                    6-Digit Email Verification Code
                                                </label>
                                                <input
                                                    type="text"
                                                    maxLength={6}
                                                    placeholder="Enter 6-digit code"
                                                    value={emailOtpInput}
                                                    onChange={(e) => setEmailOtpInput(e.target.value.replace(/\D/g, ''))}
                                                    required
                                                    autoFocus
                                                    className="w-full px-2.5 py-1.5 text-center text-sm font-mono tracking-widest text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all mb-3"
                                                />
                                            </>
                                        )}
                                    </>
                                )}

                                <button
                                    type="submit"
                                    className="w-full py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-bold transition-all shadow-sm mb-3"
                                >
                                    Verify & Login
                                </button>

                                {/* "Try another way" Button */}
                                <div className="border-t border-slate-100 pt-2.5 mb-2 w-full text-center">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setTwofaSubView('choose_method');
                                            setError('');
                                            setEmailOtpSuccessMsg('');
                                        }}
                                        className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 hover:underline inline-flex items-center gap-1"
                                    >
                                        Try another way
                                    </button>
                                </div>

                                <button
                                    type="button"
                                    onClick={resetToLogin}
                                    className="w-full text-center text-[11px] text-slate-400 hover:text-slate-600 hover:underline block"
                                >
                                    ← Back to Login
                                </button>
                            </form>
                        </div>
                    )}

                    {!is2faStep && (
                        <p className="text-[11px] mt-4 text-center text-slate-500">
                            Don't have an account?{' '}
                            <a
                                href="https://customer.snohai.com/signup"
                                className="text-blue-600 cursor-pointer hover:underline font-medium"
                            >
                                Sign up
                            </a>
                        </p>
                    )}
                </div>
            </div>

            {/* BACKUP CODES MODAL (ON FIRST TIME SETUP COMPLETION) */}
            {showBackupModal && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-in fade-in duration-200">
                    <div className="bg-white border border-slate-100 rounded-2xl shadow-2xl p-5 max-w-[340px] w-full text-center">
                        <div className="w-10 h-10 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-2 font-bold text-lg">
                            ✓
                        </div>
                        <h3 className="text-sm font-bold text-slate-800 mb-1">
                            2FA Activated Successfully!
                        </h3>
                        <p className="text-[11px] text-slate-500 mb-3">
                            Save these single-use recovery codes in a safe place. You can use them if you lose access to your Microsoft Authenticator app.
                        </p>

                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 mb-3 grid grid-cols-2 gap-1.5 text-center font-mono text-[11px] text-slate-700 font-semibold">
                            {backupCodesList.map((code, idx) => (
                                <div key={idx} className="bg-white border border-slate-100 rounded py-1 text-slate-800 shadow-2xs">
                                    {code}
                                </div>
                            ))}
                        </div>

                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => copyToClipboard(backupCodesList.join('\n'), 'codes')}
                                className="flex-1 py-1.5 border border-slate-200 text-slate-700 rounded-md text-xs font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                            >
                                {copiedCodes ? 'Copied All!' : 'Copy Codes'}
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setShowBackupModal(false);
                                    if (savedLoginData) {
                                        completeLogin(savedLoginData);
                                    }
                                }}
                                className="flex-1 py-1.5 bg-blue-600 text-white rounded-md text-xs font-bold hover:bg-blue-700 transition-colors shadow-sm cursor-pointer"
                            >
                                Continue
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 🔑 RESET PASSWORD MODAL (AUTHENTICATOR TOTP ONLY) */}
            {showResetModal && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-200">
                    <div className="bg-white border border-slate-100 rounded-2xl shadow-2xl p-5 max-w-[380px] w-full text-center relative animate-in zoom-in-95 duration-200">
                        {/* Close button */}
                        <button
                            type="button"
                            onClick={() => {
                                setShowResetModal(false);
                                setResetError('');
                            }}
                            className="absolute top-3.5 right-3.5 text-slate-400 hover:text-slate-600 p-1 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
                            title="Close"
                        >
                            <X className="w-4 h-4" />
                        </button>

                        {/* STEP 1: Authenticator Verification */}
                        {resetStep === 1 && (
                            <div>
                                <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-2.5">
                                    <ShieldCheck className="w-5 h-5" />
                                </div>
                                <h3 className="text-sm font-bold text-slate-800 mb-1">
                                    Reset Password
                                </h3>
                                <p className="text-[11px] text-slate-500 mb-2.5 leading-tight">
                                    Enter the 6-digit code from your Authenticator app (Google / Microsoft Authenticator).
                                </p>

                                {resetEmail && (
                                    <div className="bg-slate-50 border border-slate-200 rounded-lg py-1 px-2.5 mb-3 text-[11px] text-slate-600 font-mono truncate">
                                        {resetEmail}
                                    </div>
                                )}

                                {resetError && (
                                    <div className="w-full bg-red-50 text-red-600 border border-red-100 rounded-lg p-2 mb-3 text-[11px] text-left flex items-start gap-1.5">
                                        <AlertTriangle className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
                                        <span className="flex-1">{resetError}</span>
                                    </div>
                                )}

                                <form onSubmit={handleVerifyResetOtp}>
                                    <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1 block text-left">
                                        6-Digit Authenticator Code
                                    </label>
                                    <input
                                        type="text"
                                        maxLength={6}
                                        placeholder="000000"
                                        value={resetOtp}
                                        onChange={(e) => {
                                            setResetOtp(e.target.value.replace(/\D/g, ''));
                                            setResetError('');
                                        }}
                                        required
                                        autoFocus
                                        className="w-full px-2.5 py-2 text-center text-lg font-mono font-bold tracking-[0.3em] text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all mb-3 shadow-2xs"
                                    />

                                    <button
                                        type="submit"
                                        disabled={resetLoading || resetOtp.length !== 6}
                                        className="w-full py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
                                    >
                                        {resetLoading ? 'Verifying Code...' : 'Verify Code'}
                                    </button>
                                </form>
                            </div>
                        )}

                        {/* STEP 2: Set New Password */}
                        {resetStep === 2 && (
                            <div>
                                <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-2.5">
                                    <Lock className="w-5 h-5" />
                                </div>
                                <h3 className="text-sm font-bold text-slate-800 mb-1">
                                    Create New Password
                                </h3>
                                <p className="text-[11px] text-slate-500 mb-3 leading-tight">
                                    Enter and confirm your new password below.
                                </p>

                                {resetError && (
                                    <div className="w-full bg-red-50 text-red-600 border border-red-100 rounded-lg p-2 mb-3 text-[11px] text-left flex items-start gap-1.5">
                                        <AlertTriangle className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
                                        <span className="flex-1">{resetError}</span>
                                    </div>
                                )}

                                <form onSubmit={handleCompleteResetPassword} className="space-y-2.5">
                                    <div className="text-left">
                                        <div className="flex items-center justify-between mb-1">
                                            <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                                                New Password
                                            </label>
                                            {resetNewPassword && (
                                                <span className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded ${
                                                    passedResetChecks <= 2
                                                        ? "bg-red-50 text-red-500"
                                                        : passedResetChecks <= 4
                                                        ? "bg-amber-50 text-amber-600"
                                                        : passedResetChecks <= 6
                                                        ? "bg-blue-50 text-blue-600"
                                                        : "bg-emerald-50 text-emerald-600"
                                                }`}>
                                                    {resetStrengthLabel}
                                                </span>
                                            )}
                                        </div>
                                        <div className="relative">
                                            <input
                                                type={showResetNewPassword ? "text" : "password"}
                                                placeholder="Enter new password"
                                                value={resetNewPassword}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    setResetNewPassword(val);
                                                    setResetError('');
                                                    checkResetPasswordStrength(val);
                                                }}
                                                required
                                                autoFocus
                                                autoComplete="new-password"
                                                className="w-full pl-2.5 pr-8 py-1.5 text-xs text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowResetNewPassword(!showResetNewPassword)}
                                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                                            >
                                                {showResetNewPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                                            </button>
                                        </div>

                                        {/* Segmented Strength Bar */}
                                        {resetNewPassword && (
                                            <div className="mt-2 flex items-center gap-1">
                                                {[1, 2, 3, 4].map((seg) => {
                                                    let barBg = "bg-gray-100";
                                                    if (passedResetChecks > 0) {
                                                        if (passedResetChecks <= 2 && seg === 1) {
                                                            barBg = "bg-red-500";
                                                        } else if (passedResetChecks > 2 && passedResetChecks <= 4) {
                                                            if (seg === 1 || seg === 2) barBg = "bg-orange-500";
                                                        } else if (passedResetChecks > 4 && passedResetChecks <= 6) {
                                                            if (seg === 1 || seg === 2 || seg === 3) barBg = "bg-blue-500";
                                                        } else if (passedResetChecks > 6) {
                                                            barBg = "bg-green-500";
                                                        }
                                                    }
                                                    return <div key={seg} className={`h-1 flex-1 rounded-full ${barBg} transition-colors duration-150`} />;
                                                })}
                                            </div>
                                        )}
                                    </div>

                                    <div className="text-left">
                                        <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1 block">
                                            Confirm New Password
                                        </label>
                                        <div className="relative">
                                            <input
                                                type={showResetConfirmPassword ? "text" : "password"}
                                                placeholder="Re-enter new password"
                                                value={resetConfirmPassword}
                                                onChange={(e) => {
                                                    setResetConfirmPassword(e.target.value);
                                                    setResetError('');
                                                }}
                                                required
                                                autoComplete="new-password"
                                                className="w-full pl-2.5 pr-8 py-1.5 text-xs text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 transition-all"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowResetConfirmPassword(!showResetConfirmPassword)}
                                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                                            >
                                                {showResetConfirmPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                                            </button>
                                        </div>
                                    </div>

                                    {/* Strength Checklist grid */}
                                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2 text-left">
                                        <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 gap-1 sm:gap-x-2 sm:gap-y-1">
                                            {resetPasswordRules.map((rule) => (
                                                <div
                                                    key={`reset-${rule.key}`}
                                                    className={`flex items-center gap-1.5 text-[9.5px] font-semibold ${
                                                        rule.ok ? "text-emerald-600" : "text-slate-400"
                                                    }`}
                                                >
                                                    {rule.ok ? (
                                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                                    ) : (
                                                        <MinusCircle className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                                                    )}
                                                    <span className="leading-tight">{rule.label}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={resetLoading || !allResetPasswordChecksPassed || !resetNewPassword || !resetConfirmPassword}
                                        className="w-full py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer mt-2"
                                    >
                                        {resetLoading ? 'Updating Password...' : 'Reset & Update Password'}
                                    </button>
                                </form>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </>
    );
}
