# Use Node.js 16.20.2 official image as the base image
FROM node:18.20.2

# Set the working directory
WORKDIR /app

# Copy package.json and package-lock.json to the working directory
COPY package*.json ./

# Install project dependencies
RUN npm install

# Copy project files to the working directory
COPY . .

# Start the application.
# `exec` makes node the main process of the container, so it receives SIGTERM from `docker stop`
# directly. Going through `npm run` would leave npm and sh in between, and they do not pass the
# signal on, which would kill the bot without giving it a chance to close its voice sessions.
CMD ["sh", "-c", "node scripts/deploy-commands.js && exec node index.js"]
