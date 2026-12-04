// JSON Web Tokens. A token says who the bearer is. It is signed, so it
// cannot be changed, but anyone can read it, so nothing secret goes in.
import jwt from "jsonwebtoken";

export function makeTokens({ secret, expiresIn = "7d" }) {
  if (!secret || secret.length < 32) throw new Error("JWT_SECRET must be at least 32 characters.");
  return {
    sign: (user) => jwt.sign({ sub: String(user.id) }, secret, { algorithm: "HS256", expiresIn }),
    verify: (token) => jwt.verify(token, secret, { algorithms: ["HS256"] }),
  };
}
