import InvalidatedToken from "./invalidatedToken.model.js";
import { IInvalidatedTokenDocument } from "./auth.types.js";

export const invalidatedTokenRepository = {
  create(data: {
    token: string;
    expiresAt: Date;
  }): Promise<IInvalidatedTokenDocument> {
    return InvalidatedToken.create(data);
  },

  findByToken(token: string): Promise<IInvalidatedTokenDocument | null> {
    return InvalidatedToken.findOne({ token });
  },
};
