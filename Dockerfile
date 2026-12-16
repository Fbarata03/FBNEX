# website.fbnex.com: the FBNEX Cloud Engine builds this repository with this file (it deploys
# itself). It serves the same public files as fbnex.com: the website and, under /apps/dashboard,
# the dashboard. The engine sends traffic to the port in PORT.
FROM nginx:1.27-alpine
COPY apps/site/ /usr/share/nginx/html/
COPY apps/dashboard/ /usr/share/nginx/html/apps/dashboard/
RUN rm -f /usr/share/nginx/html/README.md /usr/share/nginx/html/apps/dashboard/README.md
COPY <<'CONF' /etc/nginx/templates/default.conf.template
server {
  listen ${PORT};
  root /usr/share/nginx/html;
  absolute_redirect off;
  location / { try_files $uri $uri/ =404; }
}
CONF
ENV PORT=8080
EXPOSE 8080
