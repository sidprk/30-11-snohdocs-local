# ===== Stage 1: Build ===
FROM node:20 AS builder

WORKDIR /app

# Copy package.json and package-lock.json first for cach
COPY package*.json ./

# Install dependencies using SSH (for private repos)
RUN --mount=type=ssh npm install

# Copy rest of the source code
COPY . .

# Increase Node.js memory limit to avoid OOM during build
ENV NODE_OPTIONS=--max_old_space_size=4096

# Build the React app
RUN npm run build


# ===== Stage 2: Production =====
FROM node:20-slim

WORKDIR /app

# Install serve globally
RUN npm install -g serve

# Copy only the build output from builder
COPY --from=builder /app/build ./build

# Expose port 3000
EXPOSE 3000

# Serve the built React app
CMD ["serve", "-s", "build", "-l", "3000"]
