# syntax=docker/dockerfile:1.4

FROM node:20-slim

WORKDIR /app

# Install Python + syste depsf
RUN apt-get update && apt-get install -y \
    python3 \
    python3-pip \
    python-is-python3 \
    build-essential \
    libjpeg-dev \
    zlib1g-dev \
    libfreetype6-dev \
    libopenjp2-7-dev \
    libtiff5-dev \
    git \
    openssh-client \
    && rm -rf /var/lib/apt/lists/*

# Add GitHub to known hoss (required for npm git deps)
RUN mkdir -p /root/.ssh && ssh-keyscan github.com >> /root/.ssh/known_hosts

# Install Node deps (this will pull your private repo 🔥)
COPY package*.json ./
RUN --mount=type=ssh npm install --omit=dev

# Copy rest of app
COPY . .

# Install Python deps from installed node_modules repo
RUN if [ -f node_modules/@company/common-ui/src/python/requirements.txt ]; then \
      pip3 install --no-cache-dir --break-system-packages \
      -r node_modules/@company/common-ui/src/python/requirements.txt ; \
    fi

ENV NODE_ENV=production
ENV PYTHONUNBUFFERED=1

EXPOSE 4000

CMD ["npm", "start"]
