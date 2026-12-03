FROM mcr.microsoft.com/devcontainers/javascript-node:26@sha256:294bebcbbc229249a8eb0867cf305e82aee9c307e95d46b02518c3335a663b51
COPY --from=pulumi/pulumi-base:3.279.0@sha256:81a86bf931cea63ac2b08801b5b88acad2f63a152c69423fb02b02b4ebcd24ad \
    /pulumi/bin/pulumi \
    /pulumi/bin/pulumi-language-nodejs \
    /usr/local/bin/
