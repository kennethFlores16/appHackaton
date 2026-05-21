CREATE USER IF NOT EXISTS 'agendacoche_user'@'localhost' IDENTIFIED BY 'agendacoche_password';
GRANT ALL PRIVILEGES ON agendacoche.* TO 'agendacoche_user'@'localhost';
FLUSH PRIVILEGES;
