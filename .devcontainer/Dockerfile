FROM mcr.microsoft.com/devcontainers/javascript-node:26@sha256:294bebcbbc229249a8eb0867cf305e82aee9c307e95d46b02518c3335a663b51
COPY --from=pulumi/pulumi-base:3.280.0@sha256:e34b2d5cd6b86aa69ae65197df3e52ce94b61a56fbd5e090ab69debe2ecc579d \
    /pulumi/bin/pulumi \
    /pulumi/bin/pulumi-language-nodejs \
    /usr/local/bin/
