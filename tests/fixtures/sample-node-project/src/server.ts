import express from 'express';
import { hello } from './index.js';

const app = express();
app.get('/', (req, res) => res.send(hello('world')));
export default app;
