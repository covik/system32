FROM mcr.microsoft.com/devcontainers/javascript-node:26@sha256:294bebcbbc229249a8eb0867cf305e82aee9c307e95d46b02518c3335a663b51
COPY --from=pulumi/pulumi-base:3.282.0@sha256:faf6d565d75e9aa8c95f67994b01b1760e1e5a7482a3bf84a983067d525ad012 \
    /pulumi/bin/pulumi \
    /pulumi/bin/pulumi-language-nodejs \
    /usr/local/bin/
