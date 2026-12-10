FROM node:20-bookworm-slim
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      xvfb openbox xterm x11vnc novnc xdotool scrot imagemagick \
      chromium fonts-noto-core fonts-dejavu-core fonts-noto-color-emoji \
      ca-certificates procps curl \
    && apt-get clean && find /var/lib/apt/lists -mindepth 1 -delete
WORKDIR /app
COPY package.json server.mjs restart-desktop.sh start.sh ./
RUN npm install --omit=dev --no-audit --no-fund
ENV DISPLAY=:99 NOVNC_DIR=/usr/share/novnc PORT=7860 CHROME_BIN=chromium DESKTOP_NAME=nexus-desktop
EXPOSE 7860
CMD ["bash","start.sh"]
