import express, { type ErrorRequestHandler, type Express } from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import multer from "multer";
import pinoHttp from "pino-http";
import router from "./routes";
import { UserFacingError } from "./lib/errors";
import { logger } from "./lib/logger";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
// Replit forwards requests; this gives the real address for sign-in limits.
app.set("trust proxy", 1);
// Other websites may not read recordings.
app.use(cors({ origin: false }));
app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

const handleError: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof UserFacingError) {
    res.status(err.statusCode).json({ message: err.message });
    return;
  }
  if (err instanceof multer.MulterError) {
    const tooLarge = err.code === "LIMIT_FILE_SIZE";
    res.status(tooLarge ? 413 : 400).json({
      message: tooLarge ? "This file is too large." : "The upload failed.",
    });
    return;
  }
  req.log.error({ err }, "Request failed");
  res.status(500).json({ message: "Something went wrong on the server." });
};
app.use(handleError);

export default app;
