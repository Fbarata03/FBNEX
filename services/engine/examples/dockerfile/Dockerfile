# A repository with its own Dockerfile is built as is.
FROM busybox:1.36
RUN mkdir /www && echo fbnex-example-dockerfile > /www/index.html
CMD ["sh", "-c", "exec httpd -f -p ${PORT} -h /www"]
