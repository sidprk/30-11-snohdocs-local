import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { register } from './serviceWorker'; // 👈 ADD THIS
import './index.css';


document.body.style.margin = '0';
document.body.style.fontFamily = 'sans-serif';

const rootElement = document.getElementById('root');
const root = ReactDOM.createRoot(rootElement);

root.render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);

//  ADD THIS LINE
register();