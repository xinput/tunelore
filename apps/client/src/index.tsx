import ReactDOM from "react-dom/client";
import { Provider } from "react-redux";

import App from "./App";
import store from "./services/redux";
import { registerServiceWorker } from "./tunelore/push";
import "./tunelore/design/fonts";

import "./tunelore/design/tokens.css";
import "./index.css";

const element = document.getElementById("root");
const root = ReactDOM.createRoot(element!);

root.render(
  <Provider store={store}>
    <App />
  </Provider>,
);

registerServiceWorker();
