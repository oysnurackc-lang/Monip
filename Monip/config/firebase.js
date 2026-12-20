import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

export const firebaseConfig = {
  apiKey: "AIzaSyDceooE5pk0VyAVM0zttg0pbx3yD3vZKOs",
  authDomain: "paulapp-93ae7.firebaseapp.com",
  databaseURL: "https://paulapp-93ae7-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "paulapp-93ae7",
  storageBucket: "paulapp-93ae7.firebasestorage.app",
  messagingSenderId: "1018157507647",
  appId: "1:1018157507647:web:1b2477f419b4cd09abc48a"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);