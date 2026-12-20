module.exports = (req, res) => {
  res.setHeader('Set-Cookie', 'pulse_s=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
  res.statusCode = 302; res.setHeader('Location', '/login.html'); res.end();
};
