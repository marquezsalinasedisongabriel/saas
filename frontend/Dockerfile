# ====== STAGE 1: build ======
FROM node:20-alpine AS build
WORKDIR /app

# Instala dependencias
COPY package*.json ./
RUN npm ci

# Copia el código y construye
COPY . .
ARG API_BASE=""
ENV VITE_API_BASE=${API_BASE}
ENV REACT_APP_API_BASE=${API_BASE}

RUN echo "Building with REACT_APP_API_BASE=${REACT_APP_API_BASE}"
RUN npm run build

# Normaliza salida (Vite=dist, CRA=build)
RUN if [ -d dist ]; then cp -r dist _out; \
    elif [ -d build ]; then cp -r build _out; \
    else echo "❌ No build dir (ni dist ni build)" && exit 1; fi


# ====== STAGE 2: runtime (nginx) ======
FROM nginx:alpine

# Copia los estáticos compilados
COPY --from=build /app/_out/ /usr/share/nginx/html/

# Copia configuración Nginx (ver abajo)
COPY nginx.default.conf /etc/nginx/conf.d/default.conf

# Crea script de arranque para generar config.js
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

# Archivo de salud
RUN echo "ok" > /usr/share/nginx/html/health

EXPOSE 80

ENTRYPOINT ["/entrypoint.sh"]
