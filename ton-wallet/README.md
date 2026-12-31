# My TON Cabinet

Свой интерфейс к кошельку TON: баланс, отправка, получение, NFT, домены, история, темы.
Ключи и сид-фраза остаются в Tonkeeper / TON Wallet. Каждую отправку подтверждаешь там.

## Запуск (Python 3.10+)

    pip install -r requirements.txt
    uvicorn app:app --port 8000

## Чтобы кошелёк подключался
Кошелёк на телефоне не видит `localhost`, ему нужен публичный HTTPS-адрес.
Самый простой способ — туннель cloudflared (в другом окне терминала):

    cloudflared tunnel --url http://localhost:8000

Он покажет адрес вида https://xxxx.trycloudflare.com. Перезапусти сервер с ним:

    PUBLIC_URL=https://xxxx.trycloudflare.com uvicorn app:app --port 8000

Windows (PowerShell):

    $env:PUBLIC_URL="https://xxxx.trycloudflare.com"; uvicorn app:app --port 8000

Открой этот адрес в браузере и нажми Connect Wallet.

## Внутри Telegram
В @BotFather: /newbot, затем /newapp (или Bot Settings → Menu Button) и укажи тот же HTTPS-адрес.
Адрес бесплатного туннеля меняется при каждом запуске. Для постоянной работы нужен хостинг.

## Лимиты TonAPI
Без ключа запросы ограничены. Ключ берётся в tonconsole.com и передаётся в переменной TONAPI_KEY.

## Проверка отправки
Переключи кошелёк в testnet и отправь тестовые монеты. Настоящими — сначала маленькую сумму.
