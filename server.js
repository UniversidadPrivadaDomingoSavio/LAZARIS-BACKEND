import app from "./src/app.js";

const PORT = Number(process.env.PORT);

app.listen(PORT, () => {
  console.log(`Servidor disponible en http://localhost:${PORT}`);
});
