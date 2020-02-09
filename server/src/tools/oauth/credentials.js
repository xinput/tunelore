const credentials = {
  spotify: {
    public: '1bda6c1687914623bab9fbee30595f52',
    secret: 'REDACTED',
    scopes: 'user-read-private user-read-email user-read-recently-played user-modify-playback-state',
    redirectUri: 'http://localhost:8080/oauth/spotify/callback',
  }
}

module.exports = {
  credentials,
};
