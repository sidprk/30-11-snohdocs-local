import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';


const Signup = ({API_URL}) => {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const handleSignup = async (e) => {
    e.preventDefault();
    setError('');

    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    try {
      const response = await fetch(`${API_URL}/api/auth/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ username, email, password }),
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Signup successful! Please log in.');
        navigate('/login');
      } else {
        setError(data.message || 'Signup failed');
      }
    } catch (err) {
      setError('Network error. Please try again.');
    }
  };

  return (
    <div className="flex justify-center items-center h-screen bg-[#f0f2f5]">
      <div className="bg-white p-10 rounded-[8px] shadow-[0_2px_10px_rgba(0,0,0,0.1)] w-[400px] text-center">
        <h2 className="text-[24px] mb-5 text-[#333]">Signup</h2>
        {error && <div className="text-red-500 mb-[15px]">{error}</div>}
        <form onSubmit={handleSignup} className="flex flex-col">
          <input
            type="text"
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            className="p-3 mb-[15px] rounded border border-[#ddd] text-[16px]"
          />
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="p-3 mb-[15px] rounded border border-[#ddd] text-[16px]"
          />
          <input
            type="password"
            placeholder="Password (12+ chars, mixed case, numbers, special chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            className="p-3 mb-[15px] rounded border border-[#ddd] text-[16px]"
          />
          <input
            type="password"
            placeholder="Confirm Password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            className="p-3 mb-[15px] rounded border border-[#ddd] text-[16px]"
          />
          <button type="submit" className="p-3 bg-[#1967d2] hover:bg-[#1150a8] text-white border-none rounded-[4px] text-[16px] cursor-pointer">Signup</button>
        </form>
        <p className="mt-5">
          Already have an account? <span className="mt-[15px] text-[#1967d2] cursor-pointer no-underline" onClick={() => navigate('/login')}>Log in here</span>
        </p>
      </div>
    </div>
  );
};

export default Signup;
