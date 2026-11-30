# Base image
FROM python:3.10-slim

# Install system dependencies including Open dependencies
RUN apt-get update && apt-get install -y \
    gcc \
    g++ \
    make \
    unixodbc-dev \
    curl \
    libgl1 \
    libglib2.0-0 \
    libsm6 \
    libxrender1 \
    libxext6 \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Copy requirements first for better Docker caching
COPY requirements.txt .

# Install Python dependencies
RUN pip install --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt

# Optional: ensure Gunicorn is installed
RUN pip install --no-cache-dir gunicorn

# Copy application files
COPY . .

# Expose port 5000
EXPOSE 5000

# Start app using Gunicorn (added timeout)
CMD ["gunicorn", "-w", "4", "-b", "0.0.0.0:5000", "--timeout", "300", "app:app"]
